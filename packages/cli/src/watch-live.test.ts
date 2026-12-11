import { readFile } from "node:fs/promises";
import type { JoinStatus, TransportChannel } from "@copypaste/client/realtime";
import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it, vi } from "vitest";
import { PASSPHRASE_ENV } from "./passphrase.ts";
import {
  advanceSettled,
  CLIP_ROUTE,
  cliOnSite,
  deleteAs,
  fakeTimers,
  giveReadLinkAs,
  PLAIN,
  rekeyAs,
  seedClip,
  SLUG,
  turnOffLinkAs,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";
import { LIVE_SYNC_BACK, LIVE_SYNC_DOWN, POLL_MS, watchClip } from "./watch.ts";
import { putText } from "./writes.ts";

/** The channels a watch joined, by topic, each hearing what is broadcast on it. */
type Joined = {
  hear: Map<string, (p: unknown) => unknown>;
  /** Reports a change of the channel's join, as the transport does. */
  status: (status: JoinStatus) => void;
};
const joined = vi.hoisted(() => new Map<string, Joined>());
const connected = vi.hoisted(() => ({ tokens: [] as string[], closed: 0 }));

// A transport as `connectTransport` gives one, that joins at once and asks for a token once,
// and, as realtime-js does, reports its channels ended once it is closed.
vi.mock("@copypaste/realtime/live-sync", () => ({
  connectTransport: () => async (token: () => Promise<string>) => {
    connected.tokens.push(await token());
    const ownChannels: Joined[] = [];
    return {
      channel: (topic: string): TransportChannel => {
        const channel: Joined = { hear: new Map(), status: () => {} };
        joined.set(topic, channel);
        ownChannels.push(channel);
        return {
          onBroadcast: (event, hear) => void channel.hear.set(event, hear),
          onPresenceSync: () => {},
          join: (onStatus) => {
            channel.status = onStatus;
            onStatus("joined");
          },
          track: async () => true,
          send: () => {},
        };
      },
      close: () => {
        connected.closed++;
        for (const channel of ownChannels) channel.status("ended");
      },
    };
  },
}));

const { site, onBroadcast, onNext, sent, settled } = setupTestSite();
const advance = advanceSettled(settled);

const LIVE = { driver: "copypaste" as const, url: "wss://rt.example" };
const GRANT_ROUTE = "/api/clip/realtime";
const GRANT = `POST ${GRANT_ROUTE}`;

/**
 * Watches `SLUG` live, its channels hearing what the site broadcasts, until `stop`; its io holds
 * `passphrase` when given.
 */
async function watchingLive(passphrase?: string) {
  joined.clear();
  connected.tokens.length = 0;
  connected.closed = 0;
  // As a realtime server passes each announcement on to the channel it was sent to.
  onBroadcast(async ({ topic, event, payload }) => {
    await joined.get(topic)?.hear.get(event)?.(payload);
  });
  const { io, written } = ioDouble({ env: passphrase ? { [PASSPHRASE_ENV]: passphrase } : {} });
  const stopper = new AbortController();
  const done = watchClip(cliOnSite(io), SLUG, {
    liveSync: LIVE,
    signal: stopper.signal,
    json: false,
  });
  await advance(0);
  return { written, stop: () => (stopper.abort(), done) };
}

const gets = () => sent().filter((r) => r === `GET ${CLIP_ROUTE}`).length;

/**
 * Waits until the watch sends nothing more: a switch of channels is a chain of requests (a load,
 * a grant, a join, the load the join asks for), each sent once the one before got its response.
 */
async function untilQuiet() {
  for (let before = -1; before !== site.requests.length;) {
    before = site.requests.length;
    await advance(0);
  }
}

describe("watchClip, live", () => {
  it("hears the server's events on the clip's channel, and loads on each", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const watch = await watchingLive();
    expect(sent().filter((r) => r === GRANT)).toHaveLength(1);
    expect(connected.tokens).toEqual([expect.any(String)]);
    expect(watch.written.stdout).toBe("one\n");

    await putText(by, SLUG, "two", PLAIN);
    await advance(0);
    expect(watch.written.stdout).toBe("one\ntwo\n");
    expect(site.broadcasts.at(-1)).toMatchObject({ topic: [...joined.keys()][0], event: "saved" });
    // Heard, not asked for: nothing polls.
    const loaded = gets();
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded);
    const [topic] = joined.keys();
    await joined.get(topic ?? "")?.hear.get("saved")?.({ nonsense: true });
    await advance(0);
    expect(gets()).toBe(loaded);
    await watch.stop();
    expect(connected.closed).toBe(1);
  });

  it("follows the new clip's channel once the name holds another", async () => {
    fakeTimers();
    const { by, clip: first } = await seedClip("one");
    const watch = await watchingLive();
    await deleteAs(by);
    await untilQuiet();
    expect(sent().filter((r) => r === GRANT)).toHaveLength(2);
    expect(joined.size).toBe(2);
    expect(connected.closed).toBe(1);

    const { clip: again } = await seedClip("again", { by });
    expect(again.createdAt).not.toBe(first.createdAt);
    await untilQuiet();
    expect(sent().filter((r) => r === GRANT)).toHaveLength(3);
    expect(joined.size).toBe(3);
    expect(watch.written.stdout).toBe("one\nagain\n");
    // The channels left behind ended as they closed: unheard, so nothing polls.
    expect(watch.written.stderr).toBe(
      "The clip was deleted. Waiting for the name to hold one again.\n",
    );
    const loaded = gets();
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded);
    await watch.stop();
  });

  it("follows the clip's channel under its new key once it is given one", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const watch = await watchingLive("right");
    const [topicBefore] = joined.keys();
    await rekeyAs(by, "right");
    // Opening a slot runs on Web Crypto, off the faked clock: done once it follows the new key.
    await vi.waitFor(async () => {
      await untilQuiet();
      expect(sent().filter((r) => r === GRANT)).toHaveLength(2);
    });
    // The same text under the new key: written once.
    expect(watch.written.stdout).toBe("one\n");
    expect([...joined.keys()]).toHaveLength(2);
    expect(connected.closed).toBe(1);

    // Sent on the new key's channel alone, which one granted while the clip was unencrypted never
    // hears.
    await putText(by, SLUG, "two", PLAIN);
    await untilQuiet();
    const [, topicAfter] = joined.keys();
    const saved = site.broadcasts.filter((b) => b.event === "saved" && b.topic !== topicBefore);
    expect(saved.map((b) => b.topic)).toContain(topicAfter);
    expect(site.broadcasts.filter((b) => b.topic === topicBefore).map((b) => b.event)).toEqual([
      "changed",
    ]);
    await vi.waitFor(() => expect(watch.written.stdout).toBe("one\ntwo\n"));
    const loaded = gets();
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded);
    await watch.stop();
  });

  // A read link's holder hears the clip's channel: giving one or turning it off moves it.
  it("follows the clip's channel once its read links moved it, hearing its saves there", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const watch = await watchingLive();
    const { linkId } = await giveReadLinkAs(by);
    await untilQuiet();
    await turnOffLinkAs(by, linkId);
    await untilQuiet();
    // Moved by the link, then back to the channel of a clip with no read link, as it began.
    expect(sent().filter((r) => r === GRANT)).toHaveLength(3);
    const [first, withLink] = joined.keys();
    expect(joined.size).toBe(2);
    expect(connected.closed).toBe(2);
    // Each told on the channel it was on: the link given on the first, turned off on its own.
    expect(site.broadcasts.slice(-2).map((b) => b.topic)).toEqual([first, withLink]);

    // Heard on the channel it moved to: a save loads, and nothing polls.
    await putText(by, SLUG, "two", PLAIN);
    await untilQuiet();
    expect(site.broadcasts.at(-1)).toMatchObject({ topic: first, event: "saved" });
    // Its text written once, unchanged by the links.
    expect(watch.written.stdout).toBe("one\ntwo\n");
    const loaded = gets();
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded);
    await watch.stop();
  });

  it("asks every POLL_MS while its channel isn't joined, saying so, till it joins again", async () => {
    fakeTimers();
    await seedClip("one");
    const watch = await watchingLive();
    const [channel] = joined.values();
    const loaded = gets();
    channel?.status("ended");
    await advance(POLL_MS - 1);
    expect(gets()).toBe(loaded);
    await advance(1);
    expect(gets()).toBe(loaded + 1);
    expect(watch.written.stderr).toBe(LIVE_SYNC_DOWN);

    channel?.status("joined"); // loads once, for what went unheard
    await advance(0);
    expect(gets()).toBe(loaded + 2);
    expect(watch.written.stderr).toBe(`${LIVE_SYNC_DOWN}${LIVE_SYNC_BACK}`);
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded + 2);
    await watch.stop();
  });

  it("says which limit of the server's stopped its channel, and polls", async () => {
    fakeTimers();
    await seedClip("one");
    const watch = await watchingLive();
    const [channel] = joined.values();
    const loaded = gets();
    channel?.status("addressSpent");
    await advance(POLL_MS);
    expect(gets()).toBe(loaded + 1);
    expect(watch.written.stderr).toBe(
      "Live sync is unavailable (this network has used its live sync for today); checking every 5 s.\n",
    );
    await watch.stop();
  });

  it("says the limit met as the transport reconnects after a drop", async () => {
    fakeTimers();
    await seedClip("one");
    const watch = await watchingLive();
    const [channel] = joined.values();
    const loaded = gets();
    channel?.status("ended");
    channel?.status("siteSpent");
    expect(watch.written.stderr).toBe(
      `${LIVE_SYNC_DOWN}Live sync is unavailable (the site has used its live sync for today); checking every 5 s.\n`,
    );
    // One poll at a time, though told twice.
    await advance(POLL_MS);
    expect(gets()).toBe(loaded + 1);
    await watch.stop();
  });

  it("stops polling once stopped while its channel is down", async () => {
    fakeTimers();
    await seedClip("one");
    const watch = await watchingLive();
    const [channel] = joined.values();
    channel?.status("ended");
    await watch.stop();
    const loaded = gets();
    await advance(POLL_MS * 3);
    expect(gets()).toBe(loaded);
    expect(connected.closed).toBe(1);
  });

  it("asks as often as the README says", async () => {
    const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
    expect(readme).toContain(`else every ${POLL_MS / 1000} s.`);
  });

  it("closes a channel it was joining as it stopped", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const watch = await watchingLive();
    let grant = () => {};
    const granting = new Promise<void>((resolve) => (grant = resolve));
    let asked = false;
    onNext("POST", GRANT_ROUTE, () => {
      asked = true; // for the free name's channel, held until the watch stopped
      return granting;
    });
    await deleteAs(by);
    await vi.waitFor(() => expect(asked).toBe(true));
    const stopping = watch.stop();
    grant();
    await stopping;
    await advance(0);
    expect(connected.tokens).toHaveLength(2);
    expect(connected.closed).toBe(2);
  });

  it("asks every POLL_MS when the site grants no channel, saying why", async () => {
    fakeTimers();
    site.liveSync = false;
    const { by } = await seedClip("one");
    const watch = await watchingLive();
    expect(watch.written.stderr).toMatch(
      /^Live sync is unavailable \(.+\); checking every 5 s\.\n$/,
    );
    await putText(by, SLUG, "two", PLAIN);
    await advance(POLL_MS);
    expect(watch.written.stdout).toBe("one\ntwo\n");
    await watch.stop();
  });
});
