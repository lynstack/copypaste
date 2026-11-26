import {
  BROADCAST_PATH,
  CLOSE_CODES,
  HEALTH_PATH,
  MAX_FRAME_BYTES,
} from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import { openSocket, postAnnouncement, type RunningServer } from "./harness.ts";

/** WebSocket's close code for a message too big to process (RFC 6455, 7.4.1). */
const MESSAGE_TOO_BIG = 1009;

/** What the server does with frames and requests that aren't the protocol's, and its limits. */
export function describeEdges(server: () => RunningServer) {
  const at = (path: string, init: RequestInit = {}) => fetch(`${server().httpOrigin}${path}`, init);
  const healthy = async () => (await at(HEALTH_PATH)).status;

  describe("frames that aren't the protocol's", () => {
    it.each([
      [
        "a binary frame, even of a message",
        new TextEncoder().encode('{"type":"heartbeat","ref":1}'),
      ],
      ["text that isn't JSON", "not json"],
      ["a message of no type it knows", JSON.stringify({ type: "subscribe" })],
      ["a join naming no channel", JSON.stringify({ type: "join" })],
    ])("close the connection for good, as a bad message: %s", async (_, frame) => {
      const socket = await openSocket(server());
      socket.sendRaw(frame);
      expect(await socket.ended).toEqual({ code: CLOSE_CODES.badMessage });
    });

    it("close a connection that sends a frame past the largest, and the server stays up", async () => {
      const socket = await openSocket(server());
      socket.sendRaw("x".repeat(MAX_FRAME_BYTES + 1));
      expect(await socket.ended).toEqual({ code: MESSAGE_TOO_BIG });
      expect(await healthy()).toBe(200);
    });
  });

  describe("over HTTP", () => {
    it("answers its health check, and nothing else", async () => {
      expect(await healthy()).toBe(200);
      expect((await at("/other")).status).toBe(404);
      expect((await at(BROADCAST_PATH)).status).toBe(404);
      expect((await at(HEALTH_PATH, { method: "POST" })).status).toBe(404);
      expect((await at("/other", { method: "POST" })).status).toBe(404);
    });

    it("refuses an announcement without the secret, malformed or too large", async () => {
      const message = { topic: "clip-events-x", event: "saved", payload: {} };
      expect((await postAnnouncement(server(), message, "wrong")).status).toBe(401);
      expect(
        (await at(BROADCAST_PATH, { method: "POST", body: JSON.stringify(message) })).status,
      ).toBe(401);
      const prefixed = await at(BROADCAST_PATH, {
        method: "POST",
        headers: { authorization: `Token Bearer ${server().serverSecret}` },
        body: JSON.stringify(message),
      });
      expect(prefixed.status).toBe(401);
      expect((await postAnnouncement(server(), "not json")).status).toBe(400);
      expect((await postAnnouncement(server(), { topic: "clip-events-x" })).status).toBe(400);
      const large = { ...message, payload: { text: "x".repeat(MAX_FRAME_BYTES) } };
      expect((await postAnnouncement(server(), large)).status).toBe(413);
    });

    it("takes an announcement of exactly the largest frame", async () => {
      const empty = JSON.stringify({
        topic: "clip-events-x",
        event: "saved",
        payload: { text: "" },
      });
      const text = "x".repeat(MAX_FRAME_BYTES - empty.length);
      const body = JSON.stringify({ topic: "clip-events-x", event: "saved", payload: { text } });
      expect(body.length).toBe(MAX_FRAME_BYTES);
      expect((await postAnnouncement(server(), body)).status).toBe(204);
    });
  });
}
