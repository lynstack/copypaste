import type { ServerFrame } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import {
  broadcastsOn,
  heartbeatRoundTrip,
  deviceOn,
  freshClip,
  fenceBroadcast,
  type RawSocket,
  type RunningServer,
  tokenFor,
} from "./harness.ts";

/** The presence diffs `socket` heard on `topic`, in order. */
const presenceDiffs = (socket: RawSocket, topic: string) =>
  socket.received.filter(
    (m): m is Extract<ServerFrame, { type: "presence-diff" }> =>
      m.type === "presence-diff" && m.topic === topic,
  );

const refOf = (meta: unknown) => (meta as { presence_ref: string }).presence_ref;

/** Who a channel lists as on it: its whole state as a member joins, then each change. */
export function describePresence(server: () => RunningServer) {
  describe("a channel's presence", () => {
    it("get the channel's whole presence as they join, then each change as a diff", async () => {
      const { topics } = freshClip();
      const first = await deviceOn(server(), topics, [topics.topic], "k1");
      first.send({ type: "track", topic: topics.topic, ref: 1, payload: { device: "one" } });
      expect(await first.next((m) => m.type === "tracked")).toEqual({
        type: "tracked",
        ref: 1,
        ok: true,
      });
      const second = await deviceOn(server(), topics, [topics.topic], "k2");
      const whole = await second.next((m) => m.type === "presence" && m.topic === topics.topic);
      expect(whole).toEqual({
        type: "presence",
        topic: topics.topic,
        state: { k1: [{ device: "one", presence_ref: expect.any(String) }] },
      });

      second.send({ type: "track", topic: topics.topic, ref: 2, payload: { device: "two" } });
      const diff = await first.next(
        (m) => m.type === "presence-diff" && "k2" in m.joins && m.topic === topics.topic,
      );
      expect(diff).toEqual({
        type: "presence-diff",
        topic: topics.topic,
        joins: { k2: [{ device: "two", presence_ref: expect.any(String) }] },
        leaves: {},
      });
    });

    it("list each connection under a shared key, each track with a new presence_ref", async () => {
      const { topics } = freshClip();
      const one = await deviceOn(server(), topics, [topics.topic], "shared");
      const two = await deviceOn(server(), topics, [topics.topic], "shared");
      // One after the other: a server owes no order between connections.
      one.send({ type: "track", topic: topics.topic, ref: 1, payload: { device: "one" } });
      await heartbeatRoundTrip(one);
      two.send({ type: "track", topic: topics.topic, ref: 1, payload: { device: "two" } });
      await heartbeatRoundTrip(two);
      one.send({ type: "track", topic: topics.topic, ref: 2, payload: { device: "one again" } });
      await heartbeatRoundTrip(one);
      await fenceBroadcast(server(), two, topics.topic);
      const joins = presenceDiffs(two, topics.topic).flatMap((d) => d.joins.shared ?? []);
      const leaves = presenceDiffs(two, topics.topic).flatMap((d) => d.leaves.shared ?? []);
      expect(joins.map((meta) => (meta as { device: string }).device)).toEqual([
        "one",
        "two",
        "one again",
      ]);
      expect(new Set(joins.map(refOf)).size).toBe(3);
      // Tracking again leaves the payload it tracked before, by its presence_ref.
      expect(leaves.map(refOf)).toEqual([refOf(joins[0])]);
    });

    it("refuse a track on a channel joined with no presence key, or not joined", async () => {
      const { topics } = freshClip();
      const device = await deviceOn(server(), topics, [topics.topic]);
      device.send({ type: "track", topic: topics.topic, ref: 1, payload: {} });
      const elsewhere = await deviceOn(server(), topics, [topics.eventsTopic], "k");
      elsewhere.send({ type: "track", topic: topics.topic, ref: 2, payload: {} });
      expect(await elsewhere.next((m) => m.type === "tracked" && m.ref === 2)).toMatchObject({
        ok: false,
      });
      expect(await device.next((m) => m.type === "tracked" && m.ref === 1)).toMatchObject({
        ok: false,
      });
    });

    it("lose a member's presence once it leaves or its connection closes", async () => {
      const { topics } = freshClip();
      const stays = await deviceOn(server(), topics, [topics.topic], "stays");
      const leaves = await deviceOn(server(), topics, [topics.topic], "left");
      const closes = await deviceOn(server(), topics, [topics.topic], "gone");
      for (const socket of [leaves, closes]) {
        socket.send({ type: "track", topic: topics.topic, ref: 1, payload: {} });
        await heartbeatRoundTrip(socket);
      }
      leaves.send({ type: "leave", topic: topics.topic });
      await stays.next((m) => m.type === "presence-diff" && "left" in m.leaves);
      closes.close();
      await stays.next((m) => m.type === "presence-diff" && "gone" in m.leaves);
      leaves.send({ type: "broadcast", topic: topics.topic, event: "update", payload: {} });
      await heartbeatRoundTrip(leaves);
      await fenceBroadcast(server(), stays, topics.topic);
      expect(broadcastsOn(stays, topics.topic).filter(([event]) => event === "update")).toEqual([]);
    });
    it("list a channel's whole presence oldest track first, as readers take the last", async () => {
      const { topics } = freshClip();
      const first = await deviceOn(server(), topics, [topics.topic], "shared");
      const second = await deviceOn(server(), topics, [topics.topic], "shared");
      first.send({ type: "track", topic: topics.topic, ref: 1, payload: { device: "first" } });
      await heartbeatRoundTrip(first);
      second.send({ type: "track", topic: topics.topic, ref: 1, payload: { device: "second" } });
      await heartbeatRoundTrip(second);
      // Tracked again last, though it joined first: the order is the tracks', not the joins'.
      first.send({
        type: "track",
        topic: topics.topic,
        ref: 2,
        payload: { device: "first again" },
      });
      await heartbeatRoundTrip(first);
      const joiner = await deviceOn(server(), topics, [topics.topic], "joiner");
      const whole = await joiner.next((m) => m.type === "presence" && m.topic === topics.topic);
      const devices = whole.type === "presence" ? (whole.state.shared ?? []) : [];
      expect(devices.map((meta) => (meta as { device: string }).device)).toEqual([
        "second",
        "first again",
      ]);
    });

    it("lose the presence of a member a new token ends the channel of", async () => {
      const { topics, other } = freshClip();
      const stays = await deviceOn(server(), topics, [topics.topic], "stays");
      const moves = await deviceOn(server(), topics, [topics.topic], "moves");
      moves.send({ type: "track", topic: topics.topic, ref: 1, payload: {} });
      await heartbeatRoundTrip(moves);
      moves.send({ type: "auth", token: await tokenFor(server(), other) });
      await heartbeatRoundTrip(moves);
      expect(
        await stays.next((m) => m.type === "presence-diff" && "moves" in m.leaves),
      ).toMatchObject({ joins: {}, leaves: { moves: [expect.any(Object)] } });
    });
  });
}
