// What both ends of a transfer keep alike: where it is, the signals it sends from this tab's
// address, the timers that stop with it, and how it ends.

import type { DirectEndReason, DirectSignal } from "@copypaste/protocol/api";
import type { SignalLink, StateOf, TransferEnd, TransferState } from "./transfer-state";

/** Timers that all stop at once when the transfer ends, after which none starts. */
export function transferTimers() {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let stopped = false;
  return {
    /** Runs `then` after `ms`, unless stopped; the function returned cancels it. */
    after(ms: number, then: () => void): () => void {
      if (stopped) return () => {};
      const timer = setTimeout(() => {
        timers.delete(timer);
        then();
      }, ms);
      timers.add(timer);
      return () => {
        clearTimeout(timer);
        timers.delete(timer);
      };
    },
    stop() {
      stopped = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}

export type TransferTimers = ReturnType<typeof transferTimers>;

/** The reasons this end finds for itself, which the other end hears as `failed`. */
const FOUND_HERE: readonly TransferEnd[] = ["noRoute", "lost", "peerLeft"];

/**
 * The life of transfer `id` with the tab at address `peer()` (null until known: a sender learns
 * it from the first accept, and addresses the invited presence key, `to()`, till then): tells
 * `onState` each state from the first (`waiting`) on. Once it ended or is done, it changes state
 * no more and sends no signal but its sealed `farewell`. Ending it (`end`) tells the other end
 * unless it was the one to end it, then calls `stop` once, which closes what the transfer opened.
 */
export function transferLife(options: {
  id: string;
  peer: () => string | null;
  /** Whom the signals go to: the peer's address, once known. */
  to: () => string;
  link: SignalLink;
  onState: (state: TransferState) => void;
  /** Closes what the transfer opened; `tell`: and tells the other end on the connection. */
  stop: (tell: boolean) => void;
  /** Seals the end this end gives for `reason`, once the handshake allows; null before. */
  farewell: (reason: DirectEndReason) => Promise<string> | null;
}) {
  const { id, link } = options;
  let state: TransferState = { phase: "waiting" };
  const timers = transferTimers();
  const ended = () => state.phase === "ended" || state.phase === "done";
  const become = (next: TransferState) => {
    state = next;
    options.onState(next);
  };
  const send = (event: DirectSignal["event"], payload: object) =>
    link.send({
      event,
      payload: { id, from: link.address, to: options.to(), ...payload },
    } as never);
  const signal = (event: DirectSignal["event"], payload: object) => {
    if (!ended()) send(event, payload);
  };
  /** Ends with `last`, closing what the transfer opened. */
  const finish = (last: TransferState, tell: boolean) => {
    become(last);
    timers.stop();
    options.stop(tell);
  };

  function end(reason: TransferEnd, byPeer: boolean) {
    if (ended()) return;
    if (!byPeer) {
      const told = FOUND_HERE.includes(reason) ? "failed" : (reason as DirectEndReason);
      signal("direct-end", { reason: told });
      // Past a person's confirm the other end heeds a sealed end alone.
      void options.farewell(told)?.then((box) => send("direct-sealed", { box }));
    }
    finish({ phase: "ended", reason, byPeer }, !byPeer);
  }

  options.onState(state);

  return {
    get state() {
      return state;
    },
    timers,
    ended,
    /** Moves on to `next`, unless it ended. */
    set(next: TransferState) {
      if (!ended()) become(next);
    },
    /** Changes what the state in `phase` says, if it is in `phase`. */
    update<P extends TransferState["phase"]>(phase: P, change: Partial<StateOf<P>>) {
      if (state.phase === phase) become({ ...state, ...change });
    },
    /** Sends a signal to the other end over the clip's channel, unless it ended. */
    signal,
    /**
     * Runs an async step: a browser that fails one (a connection closed under it, a description
     * it refuses) ends the transfer as `failed`, unless it ended already.
     */
    run(step: Promise<unknown>) {
      step.catch(() => end("failed", false));
    },
    /** Tells `onState` the state again: what it shows, the other end's presence say, changed. */
    told: () => options.onState(state),
    /**
     * Whether `heard` is a signal of this transfer, from its other end to this tab: to its address,
     * or, from a sender that doesn't know it yet, to the presence key it invited.
     */
    isFor(heard: DirectSignal) {
      const peer = options.peer();
      const { to } = heard.payload;
      return (
        !ended() &&
        heard.payload.id === id &&
        (peer === null || heard.payload.from === peer) &&
        (to === link.address || to === link.presenceKey())
      );
    },
    /** Ends it for `reason`, given by the other end (`byPeer`) or this one; once. */
    end,
    /** It moved all `total` bytes. */
    done(total: number) {
      if (!ended()) finish({ phase: "done", total }, false);
    },
  };
}

export type TransferLife = ReturnType<typeof transferLife>;
