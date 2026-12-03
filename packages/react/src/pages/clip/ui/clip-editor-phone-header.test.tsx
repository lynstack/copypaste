// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setupClipEditorTests, setupUser, eventually, openTab } from "../test/clip-editor-tabs";
import { channelOf } from "../test/fake-realtime";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";

setupClipEditorTests();

/** A phone's screen: below `lg`, where the panel is a sheet and the header a row of chips. */
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

const settingsButton = () => screen.queryByRole("button", { name: "Clip settings" });

describe("ClipEditor's header on a phone", () => {
  it("shows live sync in short words, named in full, beside the expiry and the settings", async () => {
    const openJoin = holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.members.add({
      key: "other",
      channel: channelOf(world.clip),
      typing: false,
      onMessage: () => {},
      onDevices: () => {},
      onStatus: () => {},
    });
    await openJoin();
    const live = await eventually(() => screen.getByRole("button", { name: "Live · 2 devices" }));
    expect(live.textContent).toBe("Live · 2");
    const header = within(defined(live.closest("header") ?? undefined));
    expect(header.getByRole("button", { name: "Clip settings" }).textContent).toBe("Settings");
    header.getByRole("button", { name: /^Expiry/ });
  });

  it("marks burn after read by the name, with no badge in the row", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const heading = screen.getByRole("heading", { level: 1 });
    within(defined(heading.parentElement ?? undefined)).getByRole("img", {
      name: "Burn after read",
    });
    expect(a.queryText(/^Burn after read$/)).toBeNull();
  });

  it("says live sync dropped in short words, its hint and Try again in its badge's panel", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    act(() => defined([...world.members][0]).onStatus("offline"));
    const badge = await eventually(() => screen.getByRole("button", { name: "Sync off" }));
    expect(a.queryAllText(/Reconnecting/)).toHaveLength(0);
    await setupUser().click(badge);
    const panel = within(document.body).getByRole("dialog", { name: "Live sync off" });
    within(panel).getByText(/Reconnecting/);
    await setupUser().click(within(panel).getByRole("button", { name: "Try again" }));
    await eventually(() => expect(world.connects).toBe(2));
  });

  it("keeps the hint of a server without live sync in its badge's panel too", async () => {
    world.liveSyncUnavailable = true;
    const a = openTab();
    const badge = await eventually(() => screen.getByRole("button", { name: "No live sync" }));
    expect(a.queryAllText(/isn't set up on this server/)).toHaveLength(0);
    await setupUser().click(badge);
    const panel = within(document.body).getByRole("dialog", { name: "Live sync off" });
    within(panel).getByText(/isn't set up on this server/);
    expect(within(panel).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shows the expiry once the new clip is saved, and says it isn't saved until then", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/Not saved yet · type to create it/);
    expect(screen.queryByRole("button", { name: /^Expiry/ })).toBeNull();
    a.type("new");
    await eventually(() => screen.getByRole("button", { name: /^Expiry/ }));
    expect(a.queryText(/Not saved yet/)).toBeNull();
  });

  it("takes the row away when the clip ends, as the strip saying so opens", async () => {
    world.clip = clipFixture({ expiresAt: new Date(Date.now() + 1_000).toISOString() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(settingsButton()).not.toBeNull();
    const band = defined(screen.getByRole("heading", { level: 1 }).closest("header") ?? undefined);
    expect(band.firstElementChild?.childElementCount).toBe(2);
    world.clip = null;
    await a.findText(/this clip has expired/i);
    expect(settingsButton()).toBeNull();
    // The header's band holds the name's line alone: the row of chips left with its contents.
    expect(band.firstElementChild?.childElementCount).toBe(1);
    expect(a.text()).toBe("hello");
  });
});
