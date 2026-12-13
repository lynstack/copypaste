import { IDEMPOTENCY_KEY_TTL_HOURS } from "@copypaste/core/limits";
import { ApiError } from "../api/api-error.ts";
import { backoffDelay } from "../http/backoff.ts";
import { randomUuid } from "../http/random-uuid.ts";

/** The longest first wait before a write is retried; each wait after it doubles. */
export const RESEND_BASE_MS = 2_000;
/** The longest any wait before retrying a write grows to. */
export const RESEND_MAX_MS = 60_000;

const RESEND_BACKOFF = { baseMs: RESEND_BASE_MS, maxMs: RESEND_MAX_MS };

/**
 * The longest a write waits before its `attempt`th retry (0: the first), past
 * every jitter: `backoffDelay`'s ceiling, unless the server asks for longer.
 */
export const longestResendWait = (attempt: number) =>
  backoffDelay(attempt, RESEND_BACKOFF, () => 1);

/**
 * How long a write is retried from its first send: an hour less than the server keeps its key,
 * so a retry is never taken for a new write.
 */
export const RESEND_FOR_MS = (IDEMPOTENCY_KEY_TTL_HOURS - 1) * 3_600_000;

/**
 * Whether a write that failed with `err` may have committed, or may succeed later: it is
 * retried. A response this client can't read (a server of another deployment) says it committed:
 * retried, it would read the same.
 */
function goesAgain(err: unknown): err is ApiError {
  if (!(err instanceof ApiError)) return false;
  const unreadable = err.status >= 200 && err.status < 300;
  return !unreadable && (err.mayHaveCommitted || err.transient);
}

/** Resolves after `ms`, or rejects with the abort's reason once `signal` aborts. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason as Error);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

declare const minted: unique symbol;

/**
 * The `Idempotency-Key` of a write that names itself: only `sendUntilAnswered` mints one, so such
 * a write can't be sent but through it, or the `Outbox` that calls it.
 */
export type IdempotencyKey = string & { readonly [minted]: true };

/** How a write is retried: until `signal` aborts, for at most `forMs` (`RESEND_FOR_MS`). */
export type Resending = {
  signal?: AbortSignal;
  /**
   * Told true when the write starts waiting to be retried, false when the retry is sent, with the
   * failure it is retried after (`cause`): no response, none in time, a server error, or the
   * server busy.
   */
  retrying?: (waiting: boolean, cause: ApiError) => void;
  /** How long after its first send a retry may still be sent, while the server keeps its key. */
  forMs?: number;
};

/**
 * Sends the write `send` makes under one `Idempotency-Key` until the server responds to it for
 * good: retried unchanged while its response may have been lost or the server turned it away for
 * now (`goesAgain`), waiting longer each time and at least as long as the server asks, for as long
 * as the server keeps the key (`forMs`). The server applies it once, so a retry that commits after
 * another changes nothing. Resolves with the response; rejects with a refusal, any other error,
 * the last failure once its time is up, or the abort of `signal`.
 */
export async function sendUntilAnswered<T>(
  send: (idempotencyKey: IdempotencyKey) => Promise<T>,
  { signal, retrying, forMs = RESEND_FOR_MS }: Resending = {},
): Promise<T> {
  const key = randomUuid() as IdempotencyKey;
  const firstSent = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(key);
    } catch (err) {
      if (signal?.aborted) throw signal.reason;
      if (!goesAgain(err)) throw err;
      retrying?.(true, err);
      const backoff = backoffDelay(attempt, RESEND_BACKOFF);
      await pause(Math.max(backoff, err.retryAfterMs ?? 0), signal);
      retrying?.(false, err);
      // Past it, asleep meanwhile or not, a retry would be taken for a new write.
      if (Date.now() - firstSent >= forMs) throw err;
    }
  }
}

/**
 * A write in an `Outbox`, described by its `tag`: waiting its turn, or `sent`; `retrying` while it
 * waits to be retried, and `retried` once a request of it was retried: its response was lost or
 * the server turned it away for now.
 */
export type OutboxEntry<Tag> = {
  readonly tag: Tag;
  readonly sent: boolean;
  readonly retrying: boolean;
  readonly retried: boolean;
};

type Slot<Tag> = { -readonly [K in keyof OutboxEntry<Tag>]: OutboxEntry<Tag>[K] };

/**
 * Writes that may still commit, in lanes: each waits until every earlier write of its lane has
 * its final response, then is sent until it has one (`sendUntilAnswered`). What it sends is built
 * once, at its turn, so every attempt is the same and its conditions see the responses before it.
 * Whoever subscribes is told each time a write is queued, sent, waits to be retried or is done.
 */
export class Outbox<Tag> {
  private readonly lanes = new Map<string, Promise<unknown>>();
  private readonly slots: Slot<Tag>[] = [];
  private readonly listeners = new Set<() => void>();

  /**
   * Queues the write described by `tag` in `lane` and resolves with its response, or rejects with
   * its refusal. `build` runs at its turn and returns what to send under the key, which may
   * resolve without sending (a newer write of the caller's replaced it); `forMs` as
   * `sendUntilAnswered` takes it.
   */
  send<T>(
    lane: string,
    tag: Tag,
    build: () => (idempotencyKey: IdempotencyKey) => Promise<T>,
    { forMs }: Pick<Resending, "forMs"> = {},
  ): Promise<T> {
    const slot: Slot<Tag> = { tag, sent: false, retrying: false, retried: false };
    this.slots.push(slot);
    this.tell();
    const before = this.lanes.get(lane) ?? Promise.resolve();
    const turn = before.then(async () => {
      slot.sent = true;
      this.tell();
      try {
        return await sendUntilAnswered(build(), {
          forMs,
          retrying: (waiting) => {
            slot.retrying = waiting;
            if (waiting) slot.retried = true;
            this.tell();
          },
        });
      } finally {
        this.remove(slot);
      }
    });
    // The next write of the lane waits for this one's final response, whatever it is.
    this.lanes.set(
      lane,
      turn.catch(() => {}),
    );
    return turn;
  }

  /** The writes queued or sent with no final response yet, oldest first. */
  get pending(): readonly OutboxEntry<Tag>[] {
    return this.slots.map(({ tag, sent, retrying, retried }) => ({
      tag,
      sent,
      retrying,
      retried,
    }));
  }

  /** Calls `listener` after each change of `pending`, until the returned cleanup. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private remove(slot: Slot<Tag>) {
    const at = this.slots.indexOf(slot);
    if (at === -1) return;
    this.slots.splice(at, 1);
    this.tell();
  }

  private tell() {
    for (const listener of [...this.listeners]) listener();
  }
}
