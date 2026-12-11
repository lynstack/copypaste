import {
  CLOSE_CODES,
  FRAME_BUDGET,
  MAX_FRAME_BYTES,
  MAX_PRESENCE_BYTES,
} from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import {
  deviceOn,
  freshClip,
  heartbeatRoundTrip,
  openSocket,
  type RunningServer,
} from "./harness.ts";

const { frames, bytes } = FRAME_BUDGET;

/** A broadcast of exactly `size` bytes, on a channel never joined: a frame the server drops. */
function frameOf(size: number) {
  const frame = (text: string) =>
    JSON.stringify({ type: "broadcast", topic: "none", event: "update", payload: { text } });
  return frame("x".repeat(size - frame("").length));
}

/** A presence payload whose JSON is `size` bytes. */
const presenceOf = (size: number) => ({ device: "x".repeat(size - '{"device":""}'.length) });

/** What one connection may send (`FRAME_BUDGET`) and track (`MAX_PRESENCE_BYTES`). */
export function describeBudget(server: () => RunningServer) {
  describe("a connection's budget", () => {
    it("takes a burst of frames at once", async () => {
      const socket = await openSocket(server());
      for (let i = 0; i < frames.burst - 1; i++) socket.send({ type: "heartbeat", ref: -i });
      await heartbeatRoundTrip(socket);
      expect(socket.received).toHaveLength(frames.burst);
    });

    it("closes a connection for good once it sends more frames than fit", async () => {
      const socket = await openSocket(server());
      // A second's worth past the burst, should the sends themselves take a while.
      for (let i = 0; i < frames.burst + frames.perSecond + 1; i++) {
        socket.send({ type: "heartbeat", ref: i });
      }
      expect(await socket.ended).toEqual({ code: CLOSE_CODES.rateExceeded });
    });

    it("takes a burst of bytes at once", async () => {
      const socket = await openSocket(server());
      const largest = frameOf(MAX_FRAME_BYTES);
      expect(new TextEncoder().encode(largest).length).toBe(MAX_FRAME_BYTES);
      // One short of the burst, which leaves room for the heartbeat after them.
      for (let i = 0; i < bytes.burst / MAX_FRAME_BYTES - 1; i++) socket.sendRaw(largest);
      await heartbeatRoundTrip(socket);
      expect(socket.received).toHaveLength(1);
    });

    it("closes a connection for good once it sends more bytes than fit", async () => {
      const socket = await openSocket(server());
      const largest = frameOf(MAX_FRAME_BYTES);
      // A second's worth past the burst, should the sends themselves take a while.
      const count = (bytes.burst + bytes.perSecond) / MAX_FRAME_BYTES + 1;
      for (let i = 0; i < count; i++) socket.sendRaw(largest);
      expect(await socket.ended).toEqual({ code: CLOSE_CODES.rateExceeded });
    });
  });

  describe("a presence's size", () => {
    it("is tracked at the largest, and refused past it, leaving what was tracked", async () => {
      const { topics } = freshClip();
      const device = await deviceOn(server(), topics, [topics.topic], "k");
      const largest = presenceOf(MAX_PRESENCE_BYTES);
      expect(new TextEncoder().encode(JSON.stringify(largest)).length).toBe(MAX_PRESENCE_BYTES);
      device.send({ type: "track", topic: topics.topic, ref: 1, payload: largest });
      expect(await device.next((m) => m.type === "tracked" && m.ref === 1)).toEqual({
        type: "tracked",
        ref: 1,
        ok: true,
      });
      const tooLarge = presenceOf(MAX_PRESENCE_BYTES + 1);
      device.send({ type: "track", topic: topics.topic, ref: 2, payload: tooLarge });
      expect(await device.next((m) => m.type === "tracked" && m.ref === 2)).toEqual({
        type: "tracked",
        ref: 2,
        ok: false,
      });

      const joining = await deviceOn(server(), topics, [topics.topic]);
      expect(await joining.next((m) => m.type === "presence")).toEqual({
        type: "presence",
        topic: topics.topic,
        state: { k: [{ ...largest, presence_ref: expect.any(String) }] },
      });
    });
  });
}
