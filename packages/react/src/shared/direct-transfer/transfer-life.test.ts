import type { DirectSignal } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import { transferLife, transferTimers } from "./transfer-life";
import type { TransferEnd, TransferState } from "./transfer-state";

/** A life whose peer is `bob`, or unknown yet (`peer` null); `sealed`: past the handshake. */
function life({ peer = "bob" as string | null, sealed = false } = {}) {
  const sent: DirectSignal[] = [];
  const states: TransferState[] = [];
  const stops: boolean[] = [];
  let current = peer;
  const it = transferLife({
    id: "t-1",
    peer: () => current,
    to: () => current ?? "p-bob",
    link: { address: "alice", presenceKey: () => "p-alice", send: (s) => sent.push(s) > 0 },
    onState: (state) => states.push(state),
    stop: (tell) => stops.push(tell),
    farewell: (reason) => (sealed ? Promise.resolve(`sealed-${reason}`) : null),
  });
  return { it, sent, states, stops, movePeer: (to: string) => (current = to) };
}

const heard = (payload: Partial<DirectSignal["payload"]>): DirectSignal => ({
  event: "direct-end",
  payload: { id: "t-1", from: "bob", to: "alice", reason: "declined", ...payload },
});

describe("transferLife", () => {
  it("tells its first state at once, and each state set", () => {
    const { it: transfer, states } = life();
    expect(states).toEqual([{ phase: "waiting" }]);
    transfer.set({ phase: "connecting" });
    transfer.told();
    expect(states).toEqual([
      { phase: "waiting" },
      { phase: "connecting" },
      { phase: "connecting" },
    ]);
    expect(transfer.state).toEqual({ phase: "connecting" });
  });

  it("sends signals from this tab's address to the peer's, as it is now", () => {
    const { it: transfer, sent, movePeer } = life();
    transfer.signal("direct-offer", { sdp: "v=0" });
    movePeer("bob-2");
    transfer.signal("direct-offer", { sdp: "v=1" });
    expect(sent.map((s) => s.payload)).toEqual([
      { id: "t-1", from: "alice", to: "bob", sdp: "v=0" },
      { id: "t-1", from: "alice", to: "bob-2", sdp: "v=1" },
    ]);
  });

  it("takes a signal from any address while it knows no peer, and addresses none", () => {
    const { it: transfer, sent } = life({ peer: null });
    expect(transfer.isFor(heard({ from: "carol" }))).toBe(true);
    transfer.signal("direct-offer", { sdp: "v=0" });
    expect(sent.map((s) => s.payload.to)).toEqual(["p-bob"]);
  });

  it("past the handshake, also seals the end it gives, after it ended", async () => {
    const { it: transfer, sent } = life({ sealed: true });
    transfer.end("noRoute", false);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((s) => s.event)).toEqual(["direct-end", "direct-sealed"]);
    expect(sent[1]?.payload).toEqual({ id: "t-1", from: "alice", to: "bob", box: "sealed-failed" });
  });

  it("takes only signals of its id, from its peer, to this page, until it ends", () => {
    const { it: transfer, movePeer } = life();
    expect(transfer.isFor(heard({}))).toBe(true);
    expect(transfer.isFor(heard({ id: "t-2" }))).toBe(false);
    expect(transfer.isFor(heard({ from: "carol" }))).toBe(false);
    expect(transfer.isFor(heard({ to: "carol" }))).toBe(false);
    expect(transfer.isFor(heard({ to: "p-alice" }))).toBe(true);
    movePeer("bob-2");
    expect(transfer.isFor(heard({ from: "bob-2" }))).toBe(true);
    transfer.end("canceled", false);
    expect(transfer.isFor(heard({ from: "bob-2" }))).toBe(false);
  });

  it.each<[TransferEnd, string]>([
    ["declined", "declined"],
    ["unsupported", "unsupported"],
    ["canceled", "canceled"],
    ["mismatch", "mismatch"],
    ["failed", "failed"],
    ["noRoute", "failed"],
    ["lost", "failed"],
    ["peerLeft", "failed"],
  ])("ended here for %s, tells the other end %s, once", (reason, told) => {
    const { it: transfer, sent, states, stops } = life();
    transfer.end(reason, false);
    transfer.end("canceled", false);
    expect(sent.map((s) => [s.event, "reason" in s.payload && s.payload.reason])).toEqual([
      ["direct-end", told],
    ]);
    expect(states.at(-1)).toEqual({ phase: "ended", reason, byPeer: false });
    expect(stops).toEqual([true]);
    expect(transfer.ended()).toBe(true);
  });

  it("ended by the other end, tells it nothing back", () => {
    const { it: transfer, sent, states, stops } = life();
    transfer.end("declined", true);
    expect(sent).toEqual([]);
    expect(states.at(-1)).toEqual({ phase: "ended", reason: "declined", byPeer: true });
    expect(stops).toEqual([false]);
  });

  it("once done, stops without telling, and ends no more", () => {
    const { it: transfer, sent, states, stops } = life();
    transfer.done(7);
    transfer.end("canceled", false);
    expect(states.at(-1)).toEqual({ phase: "done", total: 7 });
    expect(stops).toEqual([false]);
    expect(sent).toEqual([]);
  });

  it("stops its timers when it ends, and when done", () => {
    vi.useFakeTimers();
    for (const finish of ["end", "done"] as const) {
      const { it: transfer } = life();
      const fired = vi.fn();
      transfer.timers.after(10, fired);
      if (finish === "end") transfer.end("canceled", false);
      else transfer.done(1);
      vi.advanceTimersByTime(10);
      expect(fired).not.toHaveBeenCalled();
    }
  });
});

describe("transferLife, once ended", () => {
  it("changes state no more, nor sends a signal", () => {
    const { it: transfer, sent, states } = life();
    transfer.end("canceled", true);
    transfer.set({ phase: "connecting" });
    transfer.done(1);
    transfer.signal("direct-accept", { commitment: "c" });
    expect(states.slice(1)).toEqual([{ phase: "ended", reason: "canceled", byPeer: true }]);
    expect(sent).toEqual([]);
  });

  it("changes a state only in the phase it names", () => {
    const { it: transfer, states } = life();
    transfer.update("moving", { bytes: 1 });
    expect(states).toEqual([{ phase: "waiting" }]);
    transfer.set({ phase: "moving", bytes: 0, total: 2, held: false, reconnecting: false });
    transfer.update("moving", { bytes: 1 });
    expect(transfer.state).toEqual({
      phase: "moving",
      bytes: 1,
      total: 2,
      held: false,
      reconnecting: false,
    });
  });

  it("ends as failed, telling the other end, when a step it runs fails", async () => {
    const { it: transfer, sent, states } = life();
    transfer.run(Promise.reject(new Error("Closed")));
    await Promise.resolve();
    await Promise.resolve();
    expect(states.at(-1)).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    expect(sent).toHaveLength(1);
  });
});

describe("transferTimers", () => {
  it("runs each after its time, unless cancelled or stopped, and none once stopped", () => {
    vi.useFakeTimers();
    const timers = transferTimers();
    const ran: string[] = [];
    timers.after(10, () => ran.push("a"));
    const cancel = timers.after(10, () => ran.push("b"));
    timers.after(20, () => ran.push("c"));
    cancel();
    vi.advanceTimersByTime(9);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(1);
    timers.stop();
    expect(vi.getTimerCount()).toBe(0);
    timers.after(1, () => ran.push("d"))();
    timers.after(1, () => ran.push("e"));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20);
    expect(ran).toEqual(["a"]);
  });
});
