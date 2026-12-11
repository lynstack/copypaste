import { FRAME_BUDGET } from "@copypaste/protocol/wire";
import { defined, docOneLine, NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { ownerProofMessage } from "#/shared/api";
import { generateDeviceKey, signText, type DeviceKeyPair } from "./device-key";
import {
  type ChannelDevice,
  createDeviceTracker,
  DEVICE_EVENTS,
  type DeviceEvent,
  CHALLENGE_ATTEMPTS,
  CHALLENGE_RETRY_MS,
  MAX_CHALLENGES_PER_SECOND,
  MAX_PROOFS_PER_SECOND,
  TYPING_SEND_EVERY_MS,
  TYPING_SHOWN_MS,
} from "./device-tracker";
import { badge, serverJwk, TOPIC } from "./test/owner-badge";

type Sent = { from: string; event: DeviceEvent; payload: Record<string, unknown> };

/**
 * Trackers on a fake channel. Like Realtime, a broadcast reaches every other tracker; the
 * presence state is kept by the test, each tracked payload with its own server-made ref.
 */
function channel() {
  const receivers = new Map<object, (e: DeviceEvent, p: unknown) => Promise<void>>();
  const sent: Sent[] = [];
  /** Messages on their way or being handled. */
  const delivering = new Set<Promise<void>>();
  let refs = 0;
  const meta = (payload: Record<string, unknown>) => ({
    ...payload,
    presence_ref: `ref-${++refs}`,
  });

  async function join(name: string, presenceKey = name) {
    const key: DeviceKeyPair = await generateDeviceKey();
    let devices: ChannelDevice[] = [];
    let withBadge = false;
    const id = {};
    const tracker = createDeviceTracker({
      topic: TOPIC,
      selfKey: presenceKey,
      privateKey: key.privateKey,
      hasOwnerBadge: () => withBadge,
      send: (event, payload) => {
        sent.push({ from: name, event, payload });
        for (const [other, receive] of receivers) {
          if (other === id) continue;
          const delivered = new Promise<void>((done) =>
            setTimeout(() => void receive(event, payload).finally(done), 0),
          );
          delivering.add(delivered);
          void delivered.then(() => delivering.delete(delivered));
        }
      },
      onDevices: (list) => (devices = list),
    });
    tracker.setServerKey(serverJwk);
    receivers.set(id, tracker.receive);
    const payload = (ownerBadge: ReturnType<typeof badge> | null) => ({
      joinedAt: Date.now(),
      device: `${name} browser`,
      deviceKey: key.publicKey,
      ownerBadge,
    });
    return {
      tracker,
      key,
      presenceKey,
      /** A fresh tracked presence, as the server would hold it. */
      presence: (asOwner = false) => {
        withBadge = asOwner;
        tracker.setTracked(true);
        return meta(payload(asOwner ? badge(presenceKey, key.publicKey) : null));
      },
      /**
       * Someone else's payload tracked again by this connection: a new ref, same contents. Like
       * an attacker's client, it then answers challenges for it, with its own key.
       */
      replay: (other: Record<string, unknown>) => {
        withBadge = true;
        tracker.setTracked(true);
        return meta({ ...other, presence_ref: undefined });
      },
      devices: () => devices,
      owners: () => devices.filter((d) => d.owner).map((d) => d.key),
      leave: () => receivers.delete(id),
    };
  }
  /** Waits until every message sent, and every one sent in answer, has been handled. */
  async function settle() {
    while (delivering.size > 0) await Promise.all(delivering);
  }
  return {
    join,
    sent,
    settle,
    challenges: () => sent.filter((s) => s.event === "owner-challenge"),
  };
}

describe("createDeviceTracker", () => {
  it("shows the owner once its presence answers a challenge with the key its badge names", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const state = { owner: [owner.presence(true)], viewer: [viewer.presence()] };
    await owner.tracker.sync(state);
    await viewer.tracker.sync(state);
    expect(viewer.owners()).toEqual([]); // not before the answer
    await vi.waitFor(() => expect(viewer.owners()).toEqual(["owner"]));
  });

  it("never shows a copied badge as owner, even under the owner's presence key", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const ownerMeta = owner.presence(true);
    owner.leave();
    const thief = await bus.join("thief", "owner");
    const copy = thief.replay(ownerMeta);
    const viewer = await bus.join("viewer");
    const state = { owner: [copy], viewer: [viewer.presence()] };
    await thief.tracker.sync(state);
    await viewer.tracker.sync(state);
    await bus.settle();
    expect(viewer.owners()).toEqual([]);
  });

  it("asks again when the owner's presence key is reused after the owner left", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const ownerMeta = owner.presence(true);
    const state = { owner: [ownerMeta], viewer: [viewer.presence()] };
    await owner.tracker.sync(state);
    await viewer.tracker.sync(state);
    await vi.waitFor(() => expect(viewer.owners()).toEqual(["owner"]));

    const thief = await bus.join("thief", "owner");
    const copy = thief.replay(ownerMeta);
    await viewer.tracker.sync({ owner: [ownerMeta, copy], viewer: state.viewer });
    expect(viewer.owners()).toEqual([]); // two connections on one key
    owner.leave();
    await viewer.tracker.sync({ owner: [copy], viewer: state.viewer });
    await bus.settle();
    expect(viewer.owners()).toEqual([]);
  });

  it("asks again after a disconnect, even if the same payload is back", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const ownerMeta = owner.presence(true);
    const state = { owner: [ownerMeta], viewer: [viewer.presence()] };
    await owner.tracker.sync(state);
    await viewer.tracker.sync(state);
    await vi.waitFor(() => expect(viewer.owners()).toEqual(["owner"]));

    viewer.tracker.clear();
    owner.leave();
    const thief = await bus.join("thief", "owner");
    await viewer.tracker.sync({ owner: [thief.replay(ownerMeta)], viewer: state.viewer });
    await bus.settle();
    expect(viewer.owners()).toEqual([]);
  });

  it("doesn't answer for a presence it can't confirm is its own", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const ownerMeta = owner.presence(true);
    owner.tracker.setTracked(false); // its own track wasn't confirmed
    const state = { owner: [ownerMeta], viewer: [viewer.presence()] };
    await owner.tracker.sync(state);
    await viewer.tracker.sync(state);
    await bus.settle();
    expect(bus.sent.filter((s) => s.event === "owner-proof")).toEqual([]);
  });

  it("doesn't answer while another connection shares its presence key", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const ownerMeta = owner.presence(true);
    const thief = await bus.join("thief", "owner");
    thief.leave();
    const copy = thief.replay(ownerMeta);
    await owner.tracker.sync({ owner: [ownerMeta, copy] });
    // A challenge for the copy's presence must not get the owner's signature.
    await owner.tracker.receive("owner-challenge", {
      key: "owner",
      ref: copy.presence_ref,
      nonce: "n",
    });
    await bus.settle();
    expect(bus.sent.filter((s) => s.event === "owner-proof")).toEqual([]);
  });

  it("doesn't answer without an owner badge", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const ownerMeta = owner.presence(true);
    const state = { owner: [ownerMeta], viewer: [viewer.presence()] };
    await owner.tracker.sync(state);
    owner.presence(false); // drops the badge
    await viewer.tracker.sync(state);
    await bus.settle();
    expect(bus.sent.filter((s) => s.event === "owner-proof")).toEqual([]);
  });

  it("answers at most two challenges a second", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const ownerMeta = owner.presence(true);
    await owner.tracker.sync({ owner: [ownerMeta] });
    const challenge = (nonce: string) =>
      owner.tracker.receive("owner-challenge", {
        key: "owner",
        ref: ownerMeta.presence_ref,
        nonce,
      });
    await Promise.all(["n0", "n1", "n2", "n3", "n4", "n5"].map(challenge));
    expect(bus.sent.filter((s) => s.event === "owner-proof")).toHaveLength(2);
  });

  it("sends a few challenges a second at most, however often an owner tracks again", async () => {
    vi.useFakeTimers();
    const bus = channel();
    const owner = await bus.join("owner");
    owner.leave(); // it answers nothing: only what the viewer sends counts
    const viewer = await bus.join("viewer");
    // Each track is a new presence, which a viewer would challenge anew.
    for (let i = 0; i < MAX_CHALLENGES_PER_SECOND + 3; i++) {
      await viewer.tracker.sync({ owner: [owner.presence(true)], viewer: [viewer.presence()] });
    }
    expect(bus.challenges()).toHaveLength(MAX_CHALLENGES_PER_SECOND);

    // The latest presence is still asked, at its next attempt, once the second has passed.
    const latest = owner.presence(true);
    await viewer.tracker.sync({ owner: [latest], viewer: [viewer.presence()] });
    expect(bus.challenges()).toHaveLength(MAX_CHALLENGES_PER_SECOND);
    await vi.advanceTimersByTimeAsync(CHALLENGE_RETRY_MS);
    expect(bus.challenges()).toHaveLength(MAX_CHALLENGES_PER_SECOND + 1);
    expect(bus.challenges().at(-1)?.payload).toMatchObject({
      key: "owner",
      ref: latest.presence_ref,
    });
  });

  it("sends at most half the frames a realtime server takes each second", () => {
    // The other half is the text's and the caret's (live-text-budget.test.ts), with room to spare
    // for heartbeats: past the whole, the server closes the connection.
    const typingPerSecond = 1000 / TYPING_SEND_EVERY_MS;
    expect(MAX_CHALLENGES_PER_SECOND + MAX_PROOFS_PER_SECOND + typingPerSecond).toBeLessThanOrEqual(
      FRAME_BUDGET.frames.perSecond / 2,
    );
  });

  it("ignores a proof for an older challenge", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    owner.leave(); // answers are delivered by hand
    const viewer = await bus.join("viewer");
    const first = owner.presence(true);
    await viewer.tracker.sync({ owner: [first], viewer: [viewer.presence()] });
    const { payload: old } = defined(bus.challenges()[0]);
    const second = owner.presence(true);
    await viewer.tracker.sync({ owner: [second], viewer: [viewer.presence()] });

    const proof = async (c: Record<string, unknown>) => ({
      ...c,
      sig: await signText(
        owner.key.privateKey,
        ownerProofMessage(TOPIC, "owner", String(c.ref), String(c.nonce)),
      ),
    });
    await viewer.tracker.receive("owner-proof", await proof(old));
    await bus.settle();
    expect(viewer.owners()).toEqual([]);
    void viewer.tracker.receive("owner-proof", await proof(defined(bus.challenges()[1]).payload));
    await vi.waitFor(() => expect(viewer.owners()).toEqual(["owner"]));
  });

  it("asks again its set number of times, then stops; and stops at once when disposed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const bus = channel();
    const owner = await bus.join("owner");
    owner.leave();
    const viewer = await bus.join("viewer");
    await viewer.tracker.sync({ owner: [owner.presence(true)], viewer: [viewer.presence()] });
    await vi.advanceTimersByTimeAsync(0);
    expect(bus.challenges()).toHaveLength(1);
    for (let asked = 2; asked <= CHALLENGE_ATTEMPTS; asked++) {
      await vi.advanceTimersByTimeAsync(CHALLENGE_RETRY_MS - 1);
      expect(bus.challenges()).toHaveLength(asked - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(bus.challenges()).toHaveLength(asked);
    }
    await vi.advanceTimersByTimeAsync(CHALLENGE_RETRY_MS * CHALLENGE_ATTEMPTS);
    expect(bus.challenges()).toHaveLength(CHALLENGE_ATTEMPTS);

    const other = await bus.join("other");
    await other.tracker.sync({ owner: [owner.presence(true)] });
    other.tracker.dispose();
    await vi.advanceTimersByTimeAsync(CHALLENGE_RETRY_MS * CHALLENGE_ATTEMPTS);
    expect(bus.challenges().filter((c) => c.from === "other")).toHaveLength(1);
  });

  it("shows another device as typing for a few seconds, and never itself", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const bus = channel();
    const a = await bus.join("a");
    const b = await bus.join("b");
    const state = { a: [a.presence()], b: [b.presence()] };
    await a.tracker.sync(state);
    await b.tracker.sync(state);

    a.tracker.noteTyping();
    await vi.advanceTimersByTimeAsync(0);
    expect(b.devices().find((d) => d.key === "a")?.typing).toBe(true);
    expect(a.devices().find((d) => d.key === "a")?.typing).toBe(false);
    await vi.advanceTimersByTimeAsync(TYPING_SHOWN_MS - 1);
    expect(b.devices().find((d) => d.key === "a")?.typing).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(b.devices().find((d) => d.key === "a")?.typing).toBe(false);
  });

  it("ignores typing from a device that isn't on the channel", async () => {
    const bus = channel();
    const a = await bus.join("a");
    await a.tracker.sync({ a: [a.presence()] });
    const before = a.devices();
    void a.tracker.receive("typing", { key: "ghost" });
    expect(a.devices()).toBe(before); // nothing re-emitted
  });

  it("says it is typing at most every two seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const bus = channel();
    const a = await bus.join("a");
    const typingSent = () => bus.sent.filter((s) => s.event === "typing");
    a.tracker.noteTyping();
    expect(typingSent()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(TYPING_SEND_EVERY_MS - 1);
    a.tracker.noteTyping();
    expect(typingSent()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    a.tracker.noteTyping();
    expect(typingSent()).toHaveLength(2);
  });

  it("keeps the newest presence when an older one finishes checking last", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const viewer = await bus.join("viewer");
    const self = viewer.presence();
    const older = viewer.tracker.sync({ owner: [owner.presence(true)], viewer: [self] });
    const newer = viewer.tracker.sync({ viewer: [self] });
    await Promise.all([older, newer]);
    expect(viewer.devices().map((d) => d.key)).toEqual(["viewer"]);
  });

  it("forgets every device when cleared, even one still being checked", async () => {
    const bus = channel();
    const owner = await bus.join("owner");
    const a = await bus.join("a");
    const pending = a.tracker.sync({ owner: [owner.presence(true)], a: [a.presence()] });
    a.tracker.clear();
    await pending;
    expect(a.devices()).toEqual([]);
  });
});

it("spells every device event in kebab-case", () => {
  for (const event of DEVICE_EVENTS) expect(event).toMatch(NAME_CASE.kebab);
});

describe("the live sync doc", () => {
  it("states how often the typing indicator goes out", () => {
    expect(docOneLine("docs/architecture/live-sync.md")).toContain(
      `the typing indicator at most every ${TYPING_SEND_EVERY_MS / 1000} s`,
    );
  });
});
