import { TOPIC_CASES } from "@copypaste/protocol/topic-cases";
import { CLOSE_CODES } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import {
  broadcastsOn,
  heartbeatRoundTrip,
  deviceOn,
  freshClip,
  fenceBroadcast,
  openSocket,
  type RunningServer,
  tokenWithClaims,
} from "./harness.ts";

/** The case's channels, named for a clip of the test's own: `clip-a` its, `clip-b` another's. */
function scoped(name: string, clip: ReturnType<typeof freshClip>) {
  const names: Record<string, string> = {
    "clip-a": clip.topics.topic,
    "clip-events-a": clip.topics.eventsTopic,
    "clip-b": clip.other.topic,
    "clip-events-b": clip.other.eventsTopic,
  };
  const scopedName = names[name];
  if (scopedName === undefined) throw new Error(`No clip for the case's channel ${name}`);
  return scopedName;
}

/**
 * Which channels a token admits (`TOPIC_CASES`, which Supabase's policies run too): a device
 * admitted to hear joins the channel; one admitted to send reaches its members, broadcast and
 * presence alike. One refused does neither: its join ends, or its token closes the connection.
 */
export function describeAdmission(server: () => RunningServer) {
  describe("which channels a token admits", () => {
    it.each(TOPIC_CASES)("$name: $admitted", async ({ claims, topic, act, admitted }) => {
      const clip = freshClip();
      const at = scoped(topic, clip);
      const asClaims =
        claims === null
          ? null
          : {
              ...(claims.topic === undefined ? {} : { topic: scoped(claims.topic, clip) }),
              ...(claims.eventsTopic === undefined
                ? {}
                : { eventsTopic: scoped(claims.eventsTopic, clip) }),
              ...(claims.watchTopic === undefined
                ? {}
                : { watchTopic: scoped(claims.watchTopic, clip) }),
            };
      // Admitted to hear and send there, whatever the case's own token admits.
      const ownerOf = at.startsWith("clip-events-")
        ? { topic: `clip-${at.slice("clip-events-".length)}`, eventsTopic: at, watchTopic: null }
        : { topic: at, eventsTopic: `clip-events-${at.slice("clip-".length)}`, watchTopic: null };
      const listener = await deviceOn(server(), ownerOf, [at], "listener");

      const device = await openSocket(server());
      device.send({ type: "auth", token: await tokenWithClaims(server(), asClaims) });
      device.send({ type: "join", topic: at, presenceKey: "case" });
      const answer = await Promise.race([
        device.next((m) => (m.type === "joined" || m.type === "ended") && m.topic === at),
        device.ended,
      ]);
      const joined = "type" in answer && answer.type === "joined";
      const stillOpen = "type" in answer;
      if (act === "receive") {
        expect(joined).toBe(admitted);
        if (!stillOpen) expect(answer.code).toBe(CLOSE_CODES.tokenRefused);
        return;
      }
      if (act === "hearPresence") {
        // Joined either way: what it hears of a member tracking there is the case.
        expect(joined).toBe(true);
        const heardFrom = device.received.length;
        listener.send({ type: "track", topic: at, ref: 9, payload: { device: "listener" } });
        await listener.next((m) => m.type === "tracked" && m.ref === 9);
        await fenceBroadcast(server(), device, at);
        const heard = device.received
          .slice(heardFrom)
          .some((m) => m.type === "presence-diff" && m.topic === at && "listener" in m.joins);
        expect({
          state: device.received.some((m) => m.type === "presence" && m.topic === at),
          heard,
        }).toEqual({ state: admitted, heard: admitted });
        return;
      }

      const sentAt = device.received.length;
      device.send({ type: "broadcast", topic: at, event: "update", payload: { u: 1 } });
      device.send({ type: "track", topic: at, ref: 7, payload: { device: "case" } });
      const tracked = joined
        ? await device.next((m) => m.type === "tracked" && m.ref === 7, sentAt)
        : null;
      if (stillOpen) await heartbeatRoundTrip(device);
      await fenceBroadcast(server(), listener, at);
      const presence = listener.received.some(
        (m) => m.type === "presence-diff" && m.topic === at && "case" in m.joins,
      );
      expect({
        broadcast: broadcastsOn(listener, at).some(([event]) => event === "update"),
        presence,
        tracked: tracked?.type === "tracked" && tracked.ok,
      }).toEqual({ broadcast: admitted, presence: admitted, tracked: admitted });
    });
  });
}
