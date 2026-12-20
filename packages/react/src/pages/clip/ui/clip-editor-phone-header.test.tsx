// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import "../test/mock-clip-modules";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setupClipEditorTests, setupUser, eventually, openTab } from "../test/clip-editor-tabs";
import { channelOf } from "../test/fake-realtime";
import { clipFixture, world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";

setupClipEditorTests();

/** A phone's screen: below `lg`, where the panel is a sheet behind the bottom bar's button. */
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

const settingsButton = () => screen.queryByRole("button", { name: /^Clip settings/ });

describe("ClipEditor's header on a phone", () => {
  it("shows live sync in short words, named in full, at the end of the name's line", async () => {
    const openJoin = holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.members.add({
      key: "other",
      channel: channelOf(world.clip),
      typing: false,
      onMessage: () => {},
      onDirect: () => {},
      onDevices: () => {},
      onStatus: () => {},
    });
    await openJoin();
    const live = await eventually(() => screen.getByRole("button", { name: "Live · 2 devices" }));
    expect(live.textContent).toBe("Live · 2");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.parentElement?.contains(live)).toBe(true);
    // The settings and the expiry left the header for the bottom bar.
    expect(
      within(defined(live.closest("header") ?? undefined)).queryByRole("button", {
        name: /^Clip settings/,
      }),
    ).toBeNull();
  });

  it("puts the settings in the bottom bar, after sharing, showing the expiry in short", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const settings = defined(settingsButton() ?? undefined);
    expect(settings.textContent).toMatch(/^Clip settingsExpiry (\d+:\d\d|\d+ (hours?|days?))$/);
    const bar = defined(settings.parentElement ?? undefined);
    expect(within(bar).getByRole("button", { name: "Copy link" })).not.toBeNull();
    expect(bar.closest("header")).toBeNull();
  });

  it("marks burn after read by the name, with no badge in the line", async () => {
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

  it("says nothing of a server without live sync in the header, checking under the text", async () => {
    world.liveSyncUnavailable = true;
    const a = openTab();
    await eventually(() => expect(a.checkButton()).not.toBeNull());
    expect(screen.queryByRole("button", { name: "No live sync" })).toBeNull();
    world.clip = clipFixture({ content: "changed elsewhere", version: 2 });
    await a.checkForChanges();
    await eventually(() => expect(a.text()).toBe("changed elsewhere"));
  });

  it("shows the expiry once the new clip is saved, and says it isn't saved until then", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/Not saved yet · type to create it/);
    expect(settingsButton()?.textContent).toBe("Clip settings");
    a.type("new");
    await eventually(() => expect(settingsButton()?.textContent).toMatch(/^Clip settingsExpiry /));
    expect(a.queryText(/Not saved yet/)).toBeNull();
  });

  it("takes the bottom bar away when the clip ends, as the strip saying so opens", async () => {
    world.clip = clipFixture({ expiresAt: new Date(Date.now() + 1_000).toISOString() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(settingsButton()).not.toBeNull();
    world.clip = null;
    await a.findText(/this clip has expired/i);
    expect(settingsButton()).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    expect(a.text()).toBe("hello");
  });

  describe("on a touch screen, whose keyboard takes the bottom bar's place", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === "(pointer: coarse)",
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    });

    // The page hides the bar, and gives up the room kept for it, by this one attribute.
    const hidesBar = () => screen.getByRole("main").hasAttribute("data-keyboard");
    const formatRow = () => screen.queryByRole("button", { name: "Hide keyboard" });

    it("hides the bar while typing", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      expect(hidesBar()).toBe(false);
      a.focus();
      expect(hidesBar()).toBe(true);
      a.blur();
      expect(hidesBar()).toBe(false);
    });

    it("brings the bar back while the page loses focus with the caret left in the text", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      a.focus();
      expect(hidesBar()).toBe(true);
      expect(formatRow()).not.toBeNull();

      // Another app or the browser's address bar: the keyboard closes, the text stays active.
      const pageFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
      fireEvent.blur(window);
      expect(document.activeElement).toBe(a.field());
      expect(hidesBar()).toBe(false);
      expect(formatRow()).toBeNull();

      pageFocus.mockReturnValue(true);
      fireEvent.focus(window);
      expect(hidesBar()).toBe(true);
      expect(formatRow()).not.toBeNull();
    });
  });
});

describe("ClipEditor's name, cut short", () => {
  it("opens to show the whole name, to copy, only once it is cut short", async () => {
    let cut = false;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly measure: () => void) {}
        observe() {
          this.measure();
        }
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() =>
      cut ? 500 : 100,
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    const a = openTab("a-name-too-long-for-the-line");
    await eventually(() => expect(a.text()).toBe("hello"));
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.getAttribute("title")).toBe("#a-name-too-long-for-the-line");
    expect(within(heading).queryByRole("button")).toBeNull();
    a.close();

    cut = true;
    const b = openTab("a-name-too-long-for-the-line");
    await eventually(() => expect(b.text()).toBe("hello"));
    const name = within(screen.getByRole("heading", { level: 1 })).getByRole("button");
    await setupUser().click(name);
    const panel = within(document.body).getByRole("dialog", { name: "Clip name" });
    within(panel).getByText("#a-name-too-long-for-the-line");
    within(panel).getByRole("button", { name: "Copy name" });
  });
});
