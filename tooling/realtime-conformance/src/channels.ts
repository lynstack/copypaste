import { AUTH_WAIT_MS, CLOSE_CODES, MAX_FRAME_BYTES } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import {
  announce,
  broadcastsOn,
  heartbeatRoundTrip,
  deviceOn,
  freshClip,
  fenceBroadcast,
  openSocket,
  type RunningServer,
  tokenFor,
} from "./harness.ts";

/** How long before `AUTH_WAIT_MS` a connection that sent no token must still be answered. */
const JUST_BEFORE_AUTH_WAIT_MS = AUTH_WAIT_MS - 1000;

/** A token's life, in seconds: past a whole second, so it is valid when signed in any of one. */
const TOKEN_EXPIRES_IN_S = 2;

/** What a joined connection hears and sends: broadcasts, heartbeats, tokens. */
export function describeChannels(server: () => RunningServer) {
  describe("a channel's members", () => {
    it("hear a member's broadcast, never the sender itself nor another channel", async () => {
      const { topics, other } = freshClip();
      const sender = await deviceOn(server(), topics, [topics.topic]);
      const peer = await deviceOn(server(), topics, [topics.topic]);
      const elsewhere = await deviceOn(server(), other, [other.topic]);
      sender.send({ type: "broadcast", topic: topics.topic, event: "update", payload: { u: 1 } });
      await heartbeatRoundTrip(sender);
      await fenceBroadcast(server(), peer, topics.topic);
      await fenceBroadcast(server(), sender, topics.topic);
      await fenceBroadcast(server(), elsewhere, other.topic);
      expect(broadcastsOn(peer, topics.topic).filter(([event]) => event === "update")).toEqual([
        ["update", { u: 1 }],
      ]);
      expect(broadcastsOn(sender, topics.topic).filter(([event]) => event === "update")).toEqual(
        [],
      );
      expect(broadcastsOn(elsewhere, other.topic).filter(([e]) => e === "update")).toEqual([]);
    });

    it("count a connection that joins twice once, hearing each broadcast once", async () => {
      const { topics } = freshClip();
      const twice = await deviceOn(server(), topics, [topics.topic, topics.topic]);
      const sender = await deviceOn(server(), topics, [topics.topic]);
      sender.send({ type: "broadcast", topic: topics.topic, event: "update", payload: {} });
      await heartbeatRoundTrip(sender);
      await fenceBroadcast(server(), twice, topics.topic);
      expect(broadcastsOn(twice, topics.topic).filter(([event]) => event === "update")).toEqual([
        ["update", {}],
      ]);
    });

    it("hear a broadcast of exactly the largest frame", async () => {
      const { topics } = freshClip();
      const sender = await deviceOn(server(), topics, [topics.topic]);
      const peer = await deviceOn(server(), topics, [topics.topic]);
      const frame = (text: string) =>
        JSON.stringify({
          type: "broadcast",
          topic: topics.topic,
          event: "update",
          payload: { text },
        });
      const largest = frame("x".repeat(MAX_FRAME_BYTES - frame("").length));
      expect(new TextEncoder().encode(largest).length).toBe(MAX_FRAME_BYTES);
      sender.sendRaw(largest);
      const heard = await peer.next((m) => m.type === "broadcast" && m.event === "update");
      expect(heard.type === "broadcast" && heard.payload.text).toHaveLength(
        MAX_FRAME_BYTES - frame("").length,
      );
    });

    it("hear what the app's server announces on the events channel", async () => {
      const { topics } = freshClip();
      const listener = await deviceOn(server(), topics, [topics.eventsTopic]);
      const message = { topic: topics.eventsTopic, event: "saved", payload: { version: 2 } };
      await announce(server(), message.topic, message.event, message.payload);
      const heard = await listener.next((m) => m.type === "broadcast");
      expect(heard).toEqual({ type: "broadcast", ...message });
    });
  });

  describe("a connection", () => {
    it("gets each heartbeat back with its ref", async () => {
      const socket = await openSocket(server());
      socket.send({ type: "heartbeat", ref: 41 });
      expect(await socket.next((m) => m.type === "heartbeat")).toEqual({
        type: "heartbeat",
        ref: 41,
      });
    });

    it("is ended on every channel before it sends a token", async () => {
      const { topics } = freshClip();
      const socket = await openSocket(server());
      socket.send({ type: "join", topic: topics.topic });
      expect(await socket.next((m) => "topic" in m && m.topic === topics.topic)).toEqual({
        type: "ended",
        topic: topics.topic,
      });
    });

    it("waits for a token sent before its join", async () => {
      const { topics } = freshClip();
      const socket = await openSocket(server());
      socket.send({ type: "auth", token: await tokenFor(server(), topics) });
      socket.send({ type: "join", topic: topics.topic });
      expect(await socket.next((m) => "topic" in m && m.topic === topics.topic)).toEqual({
        type: "joined",
        topic: topics.topic,
      });
    });

    it(
      "is closed for good once it waits past AUTH_WAIT_MS with no token",
      { timeout: AUTH_WAIT_MS * 2 },
      async () => {
        const socket = await openSocket(server());
        // A real wait, as a server outside the test runs on its own clock: still open just
        // before AUTH_WAIT_MS, closed after it.
        await new Promise((resolve) => setTimeout(resolve, JUST_BEFORE_AUTH_WAIT_MS));
        await heartbeatRoundTrip(socket);
        expect(await socket.ended).toEqual({ code: CLOSE_CODES.tokenRefused });
      },
    );

    it("is closed for good when its token is refused", async () => {
      const socket = await openSocket(server());
      socket.send({ type: "auth", token: "forged" });
      expect(await socket.ended).toEqual({ code: CLOSE_CODES.tokenRefused });
    });

    it("is closed for good once its token expires", async () => {
      const { topics } = freshClip();
      const socket = await openSocket(server());
      socket.send({ type: "auth", token: await tokenFor(server(), topics, TOKEN_EXPIRES_IN_S) });
      socket.send({ type: "join", topic: topics.topic });
      expect(await socket.next((m) => "topic" in m && m.topic === topics.topic)).toEqual({
        type: "joined",
        topic: topics.topic,
      });
      expect(await socket.ended).toEqual({ code: CLOSE_CODES.tokenRefused });
    });

    it("keeps the channels a new token admits, and ends those it doesn't", async () => {
      const { topics, other } = freshClip();
      const socket = await deviceOn(server(), topics, [topics.topic, topics.eventsTopic]);
      const from = socket.received.length;
      socket.send({ type: "auth", token: await tokenFor(server(), topics) });
      await heartbeatRoundTrip(socket);
      socket.send({ type: "auth", token: await tokenFor(server(), other) });
      await heartbeatRoundTrip(socket);
      const ended = socket.received
        .slice(from)
        .flatMap((m) => (m.type === "ended" ? [m.topic] : []));
      // In any order: a server owes none among the channels a token ends.
      expect(ended.toSorted()).toEqual([topics.topic, topics.eventsTopic].toSorted());
    });
  });
}
