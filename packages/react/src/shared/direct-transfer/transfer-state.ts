import type { DirectEndReason, DirectSignal } from "@copypaste/protocol/api";

/** How a transfer reaches the other end outside their connection: the clip's channel. */
export type SignalLink = {
  /** This tab's address, the same on each of its pages, which the other end addresses it by. */
  address: string;
  /** The presence key of the page of this tab that shows the clip now. */
  presenceKey: () => string;
  /** Sends a signal; false when it couldn't go, the channel being down. */
  send: (signal: DirectSignal) => boolean;
};

/**
 * Why a transfer ended: a reason either end can give (`DirectEndReason`), or one this end found:
 * no direct route between the two devices (`noRoute`), the connection lost for good (`lost`), or
 * the receiver gone from the clip, or no longer allowed on it, for longer than a transfer waits
 * (`peerLeft`).
 */
export type TransferEnd = DirectEndReason | "noRoute" | "lost" | "peerLeft";

/** Where a transfer is, as both ends show it. */
export type TransferState =
  /** The sender waits for the receiver to answer its invite; the receiver, for its person to. */
  | { phase: "waiting" }
  /** The two ends exchange their descriptions. */
  | { phase: "connecting" }
  /**
   * The people compare the code. `options` (the sender's alone): the codes its person picks the
   * receiver's from, in the order shown, one of them `code`; null at the receiver, which shows
   * `code`. Each end says when its person `confirmed`, and when the other end's did.
   */
  | {
      phase: "comparing";
      code: string;
      options: readonly string[] | null;
      confirmed: boolean;
      peerConfirmed: boolean;
    }
  /**
   * The file's bytes go: `bytes` of `total` so far. `held`: the sender waits before sending more
   * (the receiver gone from the clip for now); `reconnecting`: the connection dropped and is being
   * restored.
   */
  | { phase: "moving"; bytes: number; total: number; held: boolean; reconnecting: boolean }
  /** The receiver saved every byte, as it told the sender. */
  | { phase: "done"; total: number }
  /** Ended for `reason`, given by the other end (`byPeer`) or by this one. */
  | { phase: "ended"; reason: TransferEnd; byPeer: boolean };

/** How long a transfer waits for a direct route once both people confirmed the code. */
export const CONNECT_MS = 15_000;
/** How long a transfer waits for a dropped connection, or a receiver gone from the clip. */
export const RECOVER_MS = 60_000;

/** `phase`'s state. */
export type StateOf<P extends TransferState["phase"]> = Extract<TransferState, { phase: P }>;
