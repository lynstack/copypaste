// A file's bytes over a data channel: the sender keeps within what the channel buffers and what
// the receiver acknowledged having handed on to be saved, and the receiver takes exactly the size
// the sender announced.

/** One binary message: 64 KiB, which every browser's data channel carries whole. */
export const CHUNK_BYTES = 64 * 1024;
/** How far the sender may run ahead of what the receiver acknowledged. */
export const WINDOW_BYTES = 8 * 1024 * 1024;
/** How much the sender lets the channel buffer before it waits for it to drain. */
export const BUFFERED_HIGH_BYTES = 2 * 1024 * 1024;
/** How far the channel's buffer drains before the sender goes on. */
export const BUFFERED_LOW_BYTES = 256 * 1024;
/** How much the receiver hands on between two acknowledgements. */
export const ACK_EVERY_BYTES = 1024 * 1024;

/** What the sender needs of a data channel. */
export type OutChannel = Pick<EventTarget, "addEventListener"> & {
  send: (bytes: Uint8Array<ArrayBuffer>) => void;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
};

/** The transfer was stopped: by a person, the other end, or a lost connection. */
export class TransferStopped extends Error {
  override name = "TransferStopped";
}

/**
 * Sends a file's bytes in `CHUNK_BYTES` messages, never more than `WINDOW_BYTES` past what the
 * receiver acknowledged (`acked`), nor while paused, nor while the channel buffers
 * `BUFFERED_HIGH_BYTES`: then it waits for the buffer to drain to `BUFFERED_LOW_BYTES`, which sets
 * the channel's `bufferedAmountLowThreshold`.
 */
export class FileSender {
  private sentBytes = 0;
  private ackedBytes = 0;
  private paused = false;
  private stopped: TransferStopped | null = null;
  private waiting: (() => void) | null = null;

  constructor(
    private readonly channel: OutChannel,
    private readonly onSent: (sent: number) => void,
  ) {
    channel.bufferedAmountLowThreshold = BUFFERED_LOW_BYTES;
    channel.addEventListener("bufferedamountlow", () => this.wake());
  }

  /** Bytes handed to the channel so far. */
  get sent(): number {
    return this.sentBytes;
  }

  /** The receiver handed on `size` bytes in all to be saved; one under the last is old. */
  acked(size: number): void {
    this.ackedBytes = Math.max(this.ackedBytes, Math.min(size, this.sentBytes));
    this.wake();
  }

  /** Holds the next chunk until `resume`: what is in the channel's buffer still goes. */
  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    this.wake();
  }

  /** Ends `send` with `reason`, at the next chunk. */
  stop(reason: TransferStopped): void {
    this.stopped = reason;
    this.wake();
  }

  /** Lets a waiting chunk try again. */
  private wake(): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.();
  }

  /** Whether a chunk of `length` bytes may go now. */
  private mayGo(length: number): boolean {
    return (
      !this.paused &&
      this.sentBytes + length - this.ackedBytes <= WINDOW_BYTES &&
      this.channel.bufferedAmount < BUFFERED_HIGH_BYTES
    );
  }

  private async room(length: number): Promise<void> {
    while (!this.stopped && !this.mayGo(length)) {
      await new Promise<void>((resolve) => (this.waiting = resolve));
    }
    if (this.stopped) throw this.stopped;
  }

  /** Sends every byte of `file`; rejects with the `TransferStopped` that stopped it. */
  async send(file: Blob): Promise<void> {
    const reader = file.stream().getReader();
    let pending = new Uint8Array(0);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (value) pending = joined(pending, value);
        while (pending.length >= CHUNK_BYTES || (done && pending.length > 0)) {
          const chunk = pending.slice(0, CHUNK_BYTES);
          await this.room(chunk.length);
          pending = pending.subarray(CHUNK_BYTES);
          this.channel.send(chunk);
          this.sentBytes += chunk.length;
          this.onSent(this.sentBytes);
        }
        if (done) return;
      }
    } finally {
      reader.releaseLock();
    }
  }
}

function joined(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** The sender sent more bytes than it announced. */
export class TooManyBytes extends Error {
  override name = "TooManyBytes";
}

/**
 * Takes the bytes the sender sends, `size` in all, as a stream whoever saves the file reads at its
 * own pace: each part it reads counts as handed on, acknowledged every `ACK_EVERY_BYTES` and at
 * the end (`ack`). The stream ends once `size` bytes were read; more than `size` fails it, and
 * what comes after is dropped.
 */
export class FileReceiver {
  private readonly queue: Uint8Array<ArrayBuffer>[] = [];
  private receivedBytes = 0;
  private handedOn = 0;
  private lastAcked = 0;
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  private pulling = false;
  readonly stream: ReadableStream<Uint8Array>;

  constructor(
    private readonly size: number,
    private readonly ack: (size: number) => void,
    private readonly onReceived: (received: number) => void,
  ) {
    this.stream = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          this.controller = controller;
        },
        pull: () => {
          this.pulling = true;
          this.handOn();
        },
        // Whoever saves it gave up (a download canceled): what comes next is dropped.
        cancel: () => {
          this.controller = null;
        },
      },
      { highWaterMark: 0 },
    );
  }

  /** Bytes the sender sent so far. */
  get received(): number {
    return this.receivedBytes;
  }

  /** Whether every announced byte was handed on to be saved: read from the stream. */
  get complete(): boolean {
    return this.handedOn === this.size;
  }

  /** One binary message of the sender's; past `size`, fails the stream with `TooManyBytes`. */
  push(bytes: Uint8Array<ArrayBuffer>): void {
    if (!this.controller) return;
    if (this.receivedBytes + bytes.length > this.size) {
      return this.fail(new TooManyBytes("The sender sent more than the file's size"));
    }
    this.receivedBytes += bytes.length;
    this.queue.push(bytes);
    this.onReceived(this.receivedBytes);
    if (this.pulling) this.handOn();
  }

  /** Fails the stream: the saved copy is cut short, and the browser's download fails. */
  fail(reason: Error): void {
    this.controller?.error(reason);
    this.controller = null;
  }

  private handOn(): void {
    const next = this.queue.shift();
    if (next && this.controller) {
      this.pulling = false;
      this.controller.enqueue(next);
      this.handedOn += next.length;
      if (this.handedOn - this.lastAcked >= ACK_EVERY_BYTES || this.handedOn === this.size) {
        this.lastAcked = this.handedOn;
        this.ack(this.handedOn);
      }
    }
    this.closeIfDone();
  }

  private closeIfDone(): void {
    if (this.controller && this.handedOn === this.size) {
      this.controller.close();
      this.controller = null;
    }
  }
}
