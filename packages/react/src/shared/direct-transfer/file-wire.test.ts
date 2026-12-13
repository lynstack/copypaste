import { describe, expect, it, vi } from "vitest";
import {
  ACK_EVERY_BYTES,
  BUFFERED_HIGH_BYTES,
  BUFFERED_LOW_BYTES,
  CHUNK_BYTES,
  FileReceiver,
  FileSender,
  TooManyBytes,
  TransferStopped,
  WINDOW_BYTES,
} from "./file-wire";

/** `length` bytes counting up from 0, wrapping at 251, so a misplaced chunk shows. */
const bytes = (length: number) => Uint8Array.from({ length }, (_, i) => i % 251);

/** A data channel that keeps what was sent, with a buffer the test fills and drains. */
class TestChannel extends EventTarget {
  readonly sent: Uint8Array[] = [];
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  send(chunk: Uint8Array) {
    this.sent.push(chunk);
  }
  /** The buffer drained to `amount`, and the channel says so. */
  drain(amount: number) {
    this.bufferedAmount = amount;
    this.dispatchEvent(new Event("bufferedamountlow"));
  }
}
const channel = () => new TestChannel();

/** Lets every queued step of a sender run. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * `file` as a Blob whose stream gives it cut at `cuts`; `endless`: and then never ends.
 */
function readIn(file: Uint8Array, cuts: number[], endless = false): Blob {
  const parts = [0, ...cuts].map((at, i) => file.slice(at, cuts[i] ?? file.length));
  const stream = () =>
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = parts.shift();
        if (next) controller.enqueue(next);
        else if (!endless) controller.close();
        else await new Promise(() => {});
      },
    });
  return { stream } as Blob;
}

const joined = (parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));

describe("FileSender", () => {
  it("sends a file in CHUNK_BYTES messages, the last one shorter, telling what went", async () => {
    const out = channel();
    const progress: number[] = [];
    const file = bytes(3 * CHUNK_BYTES + 100);
    await new FileSender(out, (n) => progress.push(n)).send(new Blob([file]));
    expect(out.sent.map((chunk) => chunk.length)).toEqual([
      CHUNK_BYTES,
      CHUNK_BYTES,
      CHUNK_BYTES,
      100,
    ]);
    expect(joined(out.sent)).toEqual(file);
    expect(progress).toEqual([CHUNK_BYTES, 2 * CHUNK_BYTES, 3 * CHUNK_BYTES, file.length]);
  });

  it("sends a file read in uneven parts in whole CHUNK_BYTES messages", async () => {
    const out = channel();
    const file = bytes(2 * CHUNK_BYTES + 5);
    const cuts = [100, CHUNK_BYTES + 300];
    await new FileSender(out, () => {}).send(readIn(file, cuts));
    expect(out.sent.map((chunk) => chunk.length)).toEqual([CHUNK_BYTES, CHUNK_BYTES, 5]);
    expect(joined(out.sent)).toEqual(file);
  });

  it("sends each whole chunk as soon as it was read", async () => {
    const out = channel();
    const reading = new FileSender(out, () => {}).send(readIn(bytes(CHUNK_BYTES), [], true));
    await vi.waitFor(() => expect(out.sent.map((chunk) => chunk.length)).toEqual([CHUNK_BYTES]));
    void reading;
  });

  it("sends nothing of an empty file", async () => {
    const out = channel();
    await new FileSender(out, () => {}).send(new Blob([]));
    expect(out.sent).toEqual([]);
  });

  it("stops WINDOW_BYTES past what the receiver acknowledged, and goes on once it acknowledges more", async () => {
    const out = channel();
    const sender = new FileSender(out, () => {});
    const sending = sender.send(new Blob([bytes(WINDOW_BYTES + CHUNK_BYTES)]));
    await settled();
    expect(sender.sent).toBe(WINDOW_BYTES);
    sender.acked(CHUNK_BYTES - 1);
    await settled();
    expect(sender.sent).toBe(WINDOW_BYTES);
    sender.acked(CHUNK_BYTES);
    await sending;
    expect(sender.sent).toBe(WINDOW_BYTES + CHUNK_BYTES);
  });

  it("takes no acknowledgement past what it sent, nor one older than the last", async () => {
    const out = channel();
    const sender = new FileSender(out, () => {});
    // Acknowledged ahead of time, it would run WINDOW_BYTES past bytes never received.
    sender.acked(WINDOW_BYTES);
    const sending = sender.send(new Blob([bytes(WINDOW_BYTES + CHUNK_BYTES)]));
    await settled();
    expect(sender.sent).toBe(WINDOW_BYTES);
    sender.acked(CHUNK_BYTES);
    sender.acked(0);
    await sending;
    expect(sender.sent).toBe(WINDOW_BYTES + CHUNK_BYTES);
  });

  it("waits while the channel buffers BUFFERED_HIGH_BYTES, until it drains", async () => {
    const out = channel();
    out.bufferedAmount = BUFFERED_HIGH_BYTES;
    const sender = new FileSender(out, () => {});
    expect(out.bufferedAmountLowThreshold).toBe(BUFFERED_LOW_BYTES);
    const sending = sender.send(new Blob([bytes(CHUNK_BYTES)]));
    await settled();
    expect(out.sent).toEqual([]);
    out.drain(BUFFERED_HIGH_BYTES);
    await settled();
    expect(out.sent).toEqual([]);
    out.drain(BUFFERED_HIGH_BYTES - 1);
    await sending;
    expect(out.sent).toHaveLength(1);
  });

  it("sends nothing while paused, and goes on where it was once resumed", async () => {
    const out = channel();
    const sender = new FileSender(out, () => {});
    sender.pause();
    const sending = sender.send(readIn(bytes(2 * CHUNK_BYTES), []));
    await settled();
    out.drain(0);
    await settled();
    expect(out.sent).toEqual([]);
    sender.resume();
    await sending;
    expect(joined(out.sent)).toEqual(bytes(2 * CHUNK_BYTES));
  });

  it("rejects with the reason it was stopped for, sending nothing more", async () => {
    const out = channel();
    out.bufferedAmount = BUFFERED_HIGH_BYTES;
    const sender = new FileSender(out, () => {});
    const sending = sender.send(readIn(bytes(CHUNK_BYTES), []));
    // Waiting for room, it stops all the same.
    await settled();
    const reason = new TransferStopped("canceled");
    sender.stop(reason);
    await expect(sending).rejects.toBe(reason);
    expect(reason.name).toBe("TransferStopped");
    expect(out.sent).toEqual([]);
  });
});

/** Reads `stream` to its end, one part at a time. */
async function readAll(stream: ReadableStream<Uint8Array>) {
  const parts: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return parts;
    parts.push(value);
  }
}

describe("FileReceiver", () => {
  it("acknowledges not even the whole file before it is read", async () => {
    const acks: number[] = [];
    const receiver = new FileReceiver(
      CHUNK_BYTES,
      (n) => acks.push(n),
      () => {},
    );
    receiver.push(bytes(CHUNK_BYTES));
    await settled();
    expect(acks).toEqual([]);
    await readAll(receiver.stream);
    expect(acks).toEqual([CHUNK_BYTES]);
  });

  it("hands nothing on, nor acknowledges it, before it is read", async () => {
    const acks: number[] = [];
    const receiver = new FileReceiver(
      2 * CHUNK_BYTES,
      (n) => acks.push(n),
      () => {},
    );
    const reader = receiver.stream.getReader();
    receiver.push(bytes(CHUNK_BYTES));
    await settled();
    expect(acks).toEqual([]);
    await reader.read();
    receiver.push(bytes(CHUNK_BYTES));
    await settled();
    expect(acks).toEqual([]);
    await reader.read();
    expect(acks).toEqual([2 * CHUNK_BYTES]);
  });

  it("hands the file on as read, acknowledging every ACK_EVERY_BYTES and at the end", async () => {
    const acks: number[] = [];
    const progress: number[] = [];
    const half = ACK_EVERY_BYTES / 2;
    const size = 4 * half + 10;
    const receiver = new FileReceiver(
      size,
      (n) => acks.push(n),
      (n) => progress.push(n),
    );
    const file = bytes(size);
    for (let at = 0; at < size; at += half) receiver.push(file.slice(at, at + half));
    expect(acks).toEqual([]);
    expect(receiver.complete).toBe(false);
    expect(progress).toEqual([half, 2 * half, 3 * half, 4 * half, size]);
    expect(joined(await readAll(receiver.stream))).toEqual(file);
    expect(acks).toEqual([2 * half, 4 * half, size]);
    expect(receiver.complete).toBe(true);
  });

  it("acknowledges only what was read, not what arrived", async () => {
    const acks: number[] = [];
    const receiver = new FileReceiver(
      3 * ACK_EVERY_BYTES,
      (n) => acks.push(n),
      () => {},
    );
    for (let i = 0; i < 3; i++) receiver.push(bytes(ACK_EVERY_BYTES));
    const reader = receiver.stream.getReader();
    await reader.read();
    expect(acks).toEqual([ACK_EVERY_BYTES]);
    expect(receiver.received).toBe(3 * ACK_EVERY_BYTES);
  });

  it("hands on a part that arrives after the reader asked", async () => {
    const receiver = new FileReceiver(
      10,
      () => {},
      () => {},
    );
    const reader = receiver.stream.getReader();
    const reading = reader.read();
    receiver.push(bytes(10));
    expect((await reading).value).toEqual(bytes(10));
    expect((await reader.read()).done).toBe(true);
  });

  it("drops what comes once whoever saves it gave up, never complete", async () => {
    const receiver = new FileReceiver(
      2 * CHUNK_BYTES,
      () => {},
      () => {},
    );
    const reader = receiver.stream.getReader();
    receiver.push(bytes(CHUNK_BYTES));
    await reader.read();
    await reader.cancel();
    receiver.push(bytes(CHUNK_BYTES));
    expect(receiver.received).toBe(CHUNK_BYTES);
    expect(receiver.complete).toBe(false);
  });

  it("ends at once for an empty file", async () => {
    const acks: number[] = [];
    const receiver = new FileReceiver(
      0,
      (n) => acks.push(n),
      () => {},
    );
    expect(await readAll(receiver.stream)).toEqual([]);
    expect(receiver.complete).toBe(true);
  });

  it("refuses bytes past the announced size, failing the stream and dropping the rest", async () => {
    const receiver = new FileReceiver(
      10,
      () => {},
      () => {},
    );
    receiver.push(bytes(6));
    receiver.push(bytes(5));
    receiver.push(bytes(1));
    expect(receiver.received).toBe(6);
    expect(receiver.complete).toBe(false);
    const failure: unknown = await readAll(receiver.stream).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TooManyBytes);
    expect(failure).toMatchObject({ name: "TooManyBytes" });
  });

  it("fails the stream with the reason it is given", async () => {
    const receiver = new FileReceiver(
      10,
      () => {},
      () => {},
    );
    receiver.push(bytes(4));
    const reason = new TransferStopped("lost");
    receiver.fail(reason);
    await expect(readAll(receiver.stream)).rejects.toBe(reason);
  });
});
