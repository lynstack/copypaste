// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { LIVE_SYNC_RETRY_AFTER_MS } from "./live-sync-status";
import { REJOIN_MS } from "../model/session/use-recovery-while-not-live";
import { advance, eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { savedElsewhere } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const WORDS = MESSAGES.en.clip.status;
const PAUSED = /^Live sync paused$/;
const LIMITS = ["addressFull", "addressSpent", "siteSpent"] as const;
type Limit = (typeof LIMITS)[number];

/** A time of day at which the server's day ends at 07:00 the next day, here (UTC+7). */
const EVENING = "2026-12-11T20:00:00+07:00";
const BACK = "07:00 AM tomorrow";
const HINTS: Record<Limit, string> = {
  addressFull: WORDS.liveSyncAddressFullHint,
  addressSpent: WORDS.liveSyncAddressSpentHint(BACK),
  siteSpent: WORDS.liveSyncSiteSpentHint(BACK),
};

/** A tab that was live until the realtime server ended its channel at `limit`. */
async function stoppedAt(limit: Limit) {
  vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
  vi.setSystemTime(new Date(EVENING));
  world.clip = clipFixture({ expiresAt: "2026-12-18T00:00:00.000Z" });
  const a = openTab();
  await eventually(() => expect(world.members.size).toBe(1));
  act(() => defined([...world.members][0]).onStatus(limit));
  await a.findText(PAUSED);
  return a;
}

const tabButtons = (name: string) =>
  within(document.body).queryAllByRole("button", { name }).length;
const panel = () => within(document.body).getByRole("dialog", { name: WORDS.liveSyncPaused });

describe("ClipEditor at a limit of the realtime server's", () => {
  it.each(LIMITS)("says why live sync paused at %s, on the badge and aloud", async (limit) => {
    const a = await stoppedAt(limit);
    expect(announcedLines("polite")).toEqual([`${WORDS.liveSyncPaused}. ${HINTS[limit]}`]);
    await a.openLiveSyncBadge();
    within(panel()).getByText(HINTS[limit]);
  });

  it.each([
    ["addressFull", true],
    ["addressSpent", false],
    ["siteSpent", false],
  ] as const)("at %s, offers Try again: %s", async (limit, offered) => {
    const a = await stoppedAt(limit);
    await advance(LIVE_SYNC_RETRY_AFTER_MS);
    expect(a.offersLiveSyncRetry()).toBe(offered);
    await a.openLiveSyncBadge();
    const inPanel = within(panel()).queryByRole("button", { name: "Try again" });
    expect(inPanel !== null).toBe(offered);
  });

  it.each(LIMITS)("at %s, brings other devices' changes in on Check for changes", async (limit) => {
    const a = await stoppedAt(limit);
    world.clip = savedElsewhere("hello from elsewhere");
    // The badge says why, so the footer doesn't again.
    expect(tabButtons(WORDS.liveSyncPaused)).toBe(1);
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("hello from elsewhere"));
  });

  it.each(LIMITS)("at %s, joins again on its own, and says no more of it", async (limit) => {
    const a = await stoppedAt(limit);
    await advance(REJOIN_MS); // the longest the first try to join again waits
    await eventually(() => expect(world.connects).toBe(2));
    await eventually(() => expect(a.queryText(PAUSED)).toBeNull());
    expect(a.checkButton()).toBeNull();
  });

  it.each(LIMITS)("at %s, joins again and loads as soon as the tab is looked at", async (limit) => {
    const a = await stoppedAt(limit);
    world.clip = savedElsewhere("hello from elsewhere");
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await eventually(() => expect(world.connects).toBe(2));
    await eventually(() => expect(a.text()).toBe("hello from elsewhere"));
    expect(a.queryText(PAUSED)).toBeNull();
  });

  it.each([
    ["past midnight here", "2026-12-12T01:00:00+07:00"],
    ["past the end of the server's day", "2026-12-12T07:02:00+07:00"],
  ])("names the end of the day it was told in by the time alone, %s", async (_, now) => {
    const a = await stoppedAt("siteSpent");
    vi.setSystemTime(new Date(now));
    // Any render reads the clock again.
    a.type("!");
    await a.openLiveSyncBadge();
    within(panel()).getByText(WORDS.liveSyncSiteSpentHint("07:00 AM"));
  });
});
