// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined, docOneLine } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { ClipPayload } from "#/shared/api";
import { MESSAGES } from "#/shared/i18n";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { LIVE_SYNC_RETRY_AFTER_MS } from "./live-sync-status";
import { BADGE_RETRY_MS } from "../model/session/use-owner-badge";
import { REJOIN_MAX_MS, REJOIN_MS } from "../model/session/use-recovery-while-not-live";
import {
  advance,
  pastTypingBroadcast,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
  setupUser,
  eventually,
  expectConverged,
} from "../test/clip-editor-tabs";
import { channelOf } from "../test/fake-realtime";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { flushPending } from "../test/waits";

setupClipEditorTests();

describe("ClipEditor live sync channel", () => {
  /**
   * Opens the clip with its join held, then has the server's clip become `next` unannounced,
   * the load that would show it held too, so the channel joined is `next`'s; then types, and
   * expects no text nor cursor sent over that channel.
   */
  async function expectNoTextOnChannelJoinedFor(next: ClipPayload | null) {
    const openJoin = holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const answerLoads = holdAt("getGate");
    world.clip = next;
    // Another device on that channel, whom a broadcast there would reach.
    world.members.add({
      key: "other",
      channel: channelOf(next),
      typing: false,
      onMessage: () => {},
      onDirect: () => {},
      onDevices: () => {},
      onStatus: () => {},
    });
    await openJoin();
    await a.findText(/Live · 2 devices/);
    a.type(" typed");
    await pastTypingBroadcast();
    expect(world.sent.filter((m) => m.event === "update" || m.event === "cursor")).toEqual([]);
    await answerLoads();
  }

  it("sends no text over the free name's channel, joined after the clip was deleted", () =>
    expectNoTextOnChannelJoinedFor(null));

  it("sends no text over the channel of a clip made under the name since the load", () =>
    expectNoTextOnChannelJoinedFor(
      clipFixture({ content: "new", createdAt: "2026-02-01T00:00:00.000Z" }),
    ));

  it("sends no text over the clip's channel once it turned burn-after-read unheard", () =>
    expectNoTextOnChannelJoinedFor(clipFixture({ burnAfterRead: true })));

  it("asks for an owner badge once this tab has created the clip", async () => {
    world.clip = null;
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    expect(world.badgeRequests).toBe(0);
    a.type("mine now");
    await eventually(() => expect(world.badgeRequests).toBeGreaterThan(0));
  });

  it("asks for the owner badge again after a failed attempt", async () => {
    world.badgeFailures = 1;
    openTab();
    await eventually(() => expect(world.badgeRequests).toBe(1));
    // From the attempt itself, which the wait above may have passed by a few ms.
    await advance(world.lastBadgeAt + BADGE_RETRY_MS - 1 - Date.now());
    expect(world.badgeRequests).toBe(1);
    await advance(1);
    expect(world.badgeRequests).toBe(2);
  });

  it("doesn't refetch the clip when a live tab is looked at again", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      openTab();
      await eventually(() => expect(world.members.size).toBe(1));
      await eventually(() => expect(world.gets).toBe(2)); // the load and the catch-up on join
      const gets = world.gets;

      visibility.mockReturnValue("hidden");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await advance(2 * REJOIN_MAX_MS); // hidden longer than any wait to join again
      visibility.mockReturnValue("visible");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      });
      await flushPending();
      expect(world.gets).toBe(gets);
      expect(world.connects).toBe(1);
    } finally {
      visibility.mockRestore();
    }
  });

  it("keeps a device past the limit working, catching up when looked at and joining later", async () => {
    world.channelFull = true;
    const a = openTab();
    await a.findText(/Live sync full/);
    await a.openLiveSyncBadge();
    await a.findText(/4 devices are already syncing/);

    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));

    world.channelFull = false;
    await advance(REJOIN_MS); // the longest the first try to join again waits
    await eventually(() => expect(world.members.size).toBe(1));
    expect(a.queryText(/Live sync full/)).toBeNull();
    expect(world.connects).toBe(2);
  });

  it("keeps saying live sync is full while it tries again", async () => {
    world.channelFull = true;
    const a = openTab();
    await a.findText(/Live sync full/);
    const release = holdAt("fullGate");
    await advance(REJOIN_MS); // the longest the first try to join again waits
    await eventually(() => expect(world.connects).toBe(2));
    expect(a.queryText(/Live sync full/)).not.toBeNull(); // mid-retry
    await release();
    expect(a.queryText(/Live sync full/)).not.toBeNull();
  });

  it("says it is connecting until live sync runs or says why it doesn't", async () => {
    world.channelFull = true;
    const release = holdAt("fullGate");
    const a = openTab();
    await a.findText(/Connecting…/);
    await release();
    await a.findText(/Live sync full/);
    expect(a.queryText(/Connecting…/)).toBeNull();
  });

  it("doesn't retry while the tab is hidden, and catches up when it is shown", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    world.channelFull = true;
    const a = openTab();
    await a.findText(/Live sync full/);
    await advance(REJOIN_MAX_MS);
    expect(world.connects).toBe(1);

    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    visibility.mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
  });

  it.each([
    ["a server without it", () => (world.liveSyncUnavailable = true), []],
    [
      "a host that set it up wrong, which its reporter hears",
      () => (world.liveSyncMisconfigured = true),
      [{ source: "live-sync", "error.type": "LiveSyncSetupError" }],
    ],
  ])(
    "never retries live sync on %s, and still saves and catches up",
    async (_, setUp, reported) => {
      const reports: ClientErrorReport[] = [];
      setClientErrorReporter((report) => reports.push(report));
      onTestFinished(() => setClientErrorReporter(null));
      setUp();
      const a = openTab();
      await eventually(() => expect(a.checkButton()).not.toBeNull());
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await advance(REJOIN_MAX_MS);
      expect(world.connects).toBe(1);
      expect(reports).toEqual(reported.map((report) => expect.objectContaining(report)));

      a.type("saved anyway");
      await eventually(() => expect(serverContent()).toBe("saved anyway"));
    },
  );

  // [how live sync goes down, its badge, its hint]
  it.each([
    ["a dropped channel", "drop", /Live sync off/, /^Edits still save\. Reconnecting/],
    ["a full channel", "full", /Live sync full/, /already syncing/],
  ] as const)(
    "says live sync is down on %s by its badge at once, offering Try again after a while",
    async (_, how, badge, hint) => {
      if (how === "full") world.channelFull = true;
      const a = openTab();
      if (how === "drop") {
        await eventually(() => expect(world.members.size).toBe(1));
        world.joinFailures = 1;
        act(() => defined([...world.members][0]).onStatus("offline"));
      }
      await a.findText(badge);
      // Its hint stays behind its badge, in the header, so the text below never moves.
      expect(a.queryAllText(hint)).toHaveLength(0);
      await advance(LIVE_SYNC_RETRY_AFTER_MS - 1);
      expect(a.offersLiveSyncRetry()).toBe(false);
      await advance(1);
      expect(a.offersLiveSyncRetry()).toBe(true);
      await a.openLiveSyncBadge();
      expect(a.queryAllText(hint)).toHaveLength(1);
    },
  );

  it("says nothing in the header on a server without it, which no badge could help", async () => {
    world.liveSyncUnavailable = true;
    const a = openTab();
    await eventually(() => expect(a.checkButton()).not.toBeNull());
    expect(a.queryText(/Live sync/)).toBeNull();
    await advance(LIVE_SYNC_RETRY_AFTER_MS);
    expect(a.offersLiveSyncRetry()).toBe(false);
  });

  it("joins again at once on Try again, which goes once live", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    act(() => defined([...world.members][0]).onStatus("offline"));
    await a.findText(/Live sync off/);
    await advance(LIVE_SYNC_RETRY_AFTER_MS);
    // Before its first wait to join again (`REJOIN_MS`) is over.
    expect(world.connects).toBe(1);

    await a.retryLiveSync();
    await eventually(() => expect(world.connects).toBe(2));
    await eventually(() => expect(a.queryText(/Live sync off/)).toBeNull());
    expect(a.offersLiveSyncRetry()).toBe(false);

    // Down again: Try again waits its while again.
    act(() => defined([...world.members].at(-1)).onStatus("offline"));
    await a.findText(/Live sync off/);
    await advance(LIVE_SYNC_RETRY_AFTER_MS - 1);
    expect(a.offersLiveSyncRetry()).toBe(false);
    await advance(1);
    expect(a.offersLiveSyncRetry()).toBe(true);
  });

  it("says nothing of live sync on a clip that ended, which no longer joins it", async () => {
    world.clip = clipFixture({ expiresAt: new Date(Date.now() + 1_000).toISOString() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null;
    await a.findText(/this clip has expired/i);

    await advance(LIVE_SYNC_RETRY_AFTER_MS);
    expect(a.queryText(/Live sync/)).toBeNull();
    expect(a.offersLiveSyncRetry()).toBe(false);
    expect(a.text()).toBe("hello");
  });

  it("joins again from the badge's panel at once, as a phone offers it there alone", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    act(() => defined([...world.members][0]).onStatus("offline"));
    await a.findText(/Live sync off/);
    await a.openLiveSyncBadge();
    const panel = within(document.body).getByRole("dialog", { name: "Live sync off" });
    await setupUser().click(within(panel).getByRole("button", { name: "Try again" }));
    await eventually(() => expect(world.connects).toBe(2));
  });

  it("offers no Try again for live sync back before it would", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    act(() => defined([...world.members][0]).onStatus("offline"));
    await a.findText(/Live sync off/);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await eventually(() => expect(world.members.size).toBe(1));
    expect(a.queryText(/Live sync off/)).toBeNull();
    await advance(LIVE_SYNC_RETRY_AFTER_MS);
    expect(a.offersLiveSyncRetry()).toBe(false);
  });

  it("rejoins live sync that failed to start as soon as the tab is looked at, and catches up", async () => {
    world.joinFailures = 1;
    const a = openTab();
    await a.findText(/Live sync off/);

    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await eventually(() => expect(world.members.size).toBe(1));
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
    expect(a.queryText(/Live sync off/)).toBeNull();
  });

  it("rejoins a dropped channel on its own while the tab is shown, saying it is off meanwhile", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    const member = defined([...world.members][0]);
    world.joinFailures = 1;
    act(() => member.onStatus("offline"));
    await a.findText(/Live sync off/);
    // Read as it dropped, a sheet over the page or not.
    const t = MESSAGES.en.clip.status;
    expect(announcedLines("polite")).toEqual([`${t.liveSyncOff}. ${t.liveSyncOffHint}`]);

    await advance(REJOIN_MS); // the longest the first try to join again waits
    await eventually(() => expect(world.connects).toBe(2));
    expect(a.queryText(/Live sync off/)).not.toBeNull(); // that attempt failed too

    await advance(2 * REJOIN_MS); // the longest the second waits
    await eventually(() => expect(world.connects).toBe(3));
    await eventually(() => expect(a.queryText(/Live sync off/)).toBeNull());
  });

  it("joins again once for a plain clip its grant names the notices of alone, until a load tells", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    const member = defined([...world.members][0]);
    // Encrypted elsewhere, unheard: the page still shows it unencrypted, and its loads fail.
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", version: 2 });
    world.failGet = 503;
    act(() => member.onStatus("offline"));
    await advance(REJOIN_MS);
    await eventually(() => expect(world.eventListeners.size).toBe(1));

    // Joined again once for the unencrypted clip it shows, granted only the notices again: no more.
    await advance(REJOIN_MAX_MS);
    await flushPending();
    expect(world.connects).toBe(3);
    expect(a.text()).toBe("hello");
  });

  it("has the server tell the live devices about a save from a device off the channel", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    world.channelFull = true;
    const k = openTab();
    await k.findText(/Live sync full/);

    k.type("hello from K");
    await eventually(() => expect(serverContent()).toBe("hello from K"));
    // A shows K's text, so its next edit builds on it instead of overwriting it.
    await eventually(() => expect(a.text()).toBe("hello from K"));
    a.type("hello from K!");
    await expectConverged("hello from K!", a);
  });
  it("shows in the devices list that another device is typing", async () => {
    const { a, b } = await openTwoTabs();
    await b.findText(/Live · 2 devices/);
    a.type("hello there");
    await b.openDevices();
    await b.findText(/^typing… ·$/);
    await b.findText(/^You$/);
    expect(b.queryText(/^Open this clip on another device/)).toBeNull();
  });

  it("offers to open the clip on another device while this one is alone on it", async () => {
    const a = openTab();
    await a.findText(/^Live$/);
    await a.openDevices();
    await a.findText(/^Open this clip on another device/);
  });

  it("says live sync runs, with the devices on it, and shows them in its panel", async () => {
    const a = openTab();
    await a.findText(/^Live$/);
    const b = openTab();
    await b.findText(/Live · 2 devices/);
    const live = within(document.body).getAllByRole("button", { name: /^Live · 2 devices/ })[1];
    await setupUser().click(live as HTMLElement);
    expect(live?.getAttribute("aria-expanded")).toBe("true");
    within(document.body).getByRole("dialog", { name: "Devices" });
    await b.findText(/^You$/);

    act(() => defined([...world.members][1]).onStatus("offline"));
    await b.findText(/Live sync off/);
    expect(b.queryText(/^Live( ·|$)/)).toBeNull();
  });

  it("closes the devices' panel live sync takes away, focus going on, and leaves it closed", async () => {
    const a = openTab();
    await a.findText(/^Live$/);
    await a.openDevices();
    await a.findText(/^Open this clip on another device/);
    within(document.body).getByRole("dialog", { name: "Devices" }).querySelector("button")?.focus();
    world.joinFailures = 1;
    act(() => defined([...world.members][0]).onStatus("offline"));
    await a.findText(/Live sync off/);
    expect(document.activeElement).not.toBe(document.body);

    await advance(REJOIN_MS); // the longest the first try to join again waits
    await advance(2 * REJOIN_MS); // the longest the second waits
    await a.findText(/^Live$/);
    expect(within(document.body).queryByRole("dialog", { name: "Devices" })).toBeNull();
  });

  it("hides the devices list once live sync drops, instead of showing who may have left", async () => {
    const { b } = await openTwoTabs();
    await b.findText(/Live · 2 devices/);
    const memberB = defined([...world.members][1]);
    act(() => memberB.onStatus("offline"));
    await b.findText(/Live sync off/);
    expect(b.queryText(/2 devices/)).toBeNull();
  });
});

describe("the live sync doc on rejoining", () => {
  it("states how long a device waits to rejoin live sync", () => {
    const first = `${REJOIN_MS / 2_000}–${REJOIN_MS / 1_000} s`;
    expect(docOneLine("docs/architecture/live-sync.md")).toContain(
      `again after ${first}, doubling up to ${REJOIN_MAX_MS / 60_000} minutes`,
    );
  });
});
