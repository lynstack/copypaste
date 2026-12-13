import { describe, expect, it, vi } from "vitest";
import { heldCandidates, RESTART_EVERY_MS, watchConnection } from "./transfer-core";
import { transferTimers } from "./transfer-life";
import { RECOVER_MS } from "./transfer-state";

const candidate = (n: number) => ({ candidate: `candidate:${n}`, sdpMid: "0", sdpMLineIndex: 0 });

/** A connection that keeps the candidates added, and whose ICE state the test sets. */
class Connection extends EventTarget {
  added: unknown[] = [];
  iceConnectionState: RTCIceConnectionState = "connected";
  async addIceCandidate(given: unknown) {
    this.added.push(given);
  }
  ice(state: RTCIceConnectionState) {
    this.iceConnectionState = state;
    this.dispatchEvent(new Event("iceconnectionstatechange"));
  }
}

describe("heldCandidates", () => {
  it("holds the other end's candidates until this person confirmed, then adds each once", async () => {
    const connection = new Connection();
    const held = heldCandidates();
    await held.received([candidate(1)]);
    expect(connection.added).toEqual([]);
    await held.confirmed(connection as unknown as RTCPeerConnection);
    expect(connection.added).toEqual([candidate(1)]);
    await held.received([candidate(2)]);
    expect(connection.added).toEqual([candidate(1), candidate(2)]);
  });

  it("adds nothing it was never given", async () => {
    const connection = new Connection();
    await heldCandidates().confirmed(connection as unknown as RTCPeerConnection);
    expect(connection.added).toEqual([]);
  });
});

function watched(moving = true) {
  vi.useFakeTimers();
  const connection = new Connection();
  const told: string[] = [];
  const on = {
    moving: () => moving,
    reconnecting: (down: boolean) => told.push(down ? "down" : "up"),
    restart: () => told.push("restart"),
    lost: () => told.push("lost"),
  };
  watchConnection(connection as unknown as RTCPeerConnection, transferTimers(), on);
  return { connection, told };
}

describe("watchConnection", () => {
  it.each<RTCIceConnectionState>(["disconnected", "failed"])(
    "when %s, restarts every RESTART_EVERY_MS and gives up after RECOVER_MS",
    async (state) => {
      const { connection, told } = watched();
      connection.ice(state);
      connection.ice(state === "failed" ? "disconnected" : "failed");
      expect(told).toEqual(["down", "restart"]);
      await vi.advanceTimersByTimeAsync(RESTART_EVERY_MS - 1);
      expect(told).toEqual(["down", "restart"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(told).toEqual(["down", "restart", "restart"]);
      await vi.advanceTimersByTimeAsync(RECOVER_MS - RESTART_EVERY_MS - 1);
      expect(told.filter((t) => t === "restart")).toHaveLength(RECOVER_MS / RESTART_EVERY_MS);
      expect(told).not.toContain("lost");
      await vi.advanceTimersByTimeAsync(1);
      expect(told).toContain("lost");
    },
  );

  it("says it is back, and stops waiting, once connected again", async () => {
    const { connection, told } = watched();
    connection.ice("checking");
    expect(told).toEqual([]);
    connection.ice("disconnected");
    connection.ice("connected");
    connection.ice("completed");
    await vi.advanceTimersByTimeAsync(RECOVER_MS);
    // Back, it restarts no more.
    expect(told).toEqual(["down", "restart", "up"]);
    connection.ice("failed");
    expect(told).toEqual(["down", "restart", "up", "down", "restart"]);
  });

  it("ignores the connection before the file moves", () => {
    const { connection, told } = watched(false);
    connection.ice("disconnected");
    expect(told).toEqual([]);
  });
});
