// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  broadcast,
  eventually,
  openTab,
  openTwoTabs,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

describe("ClipEditor ending", () => {
  it("ends the clip, keeping the text, once the server says it expired", async () => {
    world.clip = clipFixture({ expiresAt: new Date(Date.now() + 1_000).toISOString() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null;

    await a.findText(/this clip has expired/i);
    expect(a.text()).toBe("hello");
    // Read past a modal sheet over the page, which would hide an alert in it.
    const { editor, ended } = MESSAGES.en.clip;
    expect(announcedLines("assertive")).toEqual([editor.endedTextKept(ended.expired)]);
  });

  it("tells the creator when someone opens their burn-after-read clip, keeping the text", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // revealed by someone with the link
    broadcast({ event: "deleted", payload: { revealed: true } });

    await a.findText(/someone opened this clip/i);
    expect(a.text()).toBe("hello");
  });

  it("doesn't claim someone opened a burn-after-read clip that ended another way", async () => {
    world.clip = clipFixture({ burnAfterRead: true });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // deleted on the creator's other device, or expired
    broadcast({ event: "deleted", payload: {} });

    await a.findText(/this clip was deleted/i);
    expect(a.queryText(/someone opened/i)).toBeNull();
  });

  it("deletes the clip and tells the other devices, which keep the text", async () => {
    const { a, b } = await openTwoTabs();
    // The link card's Copy link (its QR code and share sheet aside), and the bottom bar's two.
    expect(b.shareButtons()).toHaveLength(3);
    await a.deleteClip();

    await a.findText(/you deleted this clip/i);
    await b.findText(/deleted on another device/i);
    expect(b.text()).toBe("hello");
    expect(world.clip).toBeNull();
    // Its link leads nowhere now, so nothing offers it.
    expect(b.shareButtons()).toHaveLength(0);
  });

  it("moves focus to the text when the clip ends under a focused Copy link", async () => {
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));
    b.shareButtons()[0]?.focus();
    // Another device deletes the clip; the server tells the channel.
    act(() => {
      world.clip = null;
      for (const member of world.members) member.onMessage({ event: "deleted", payload: {} });
    });
    await b.findText(/deleted on another device/i);
    expect(b.shareButtons()).toHaveLength(0);
    expect(document.activeElement).toBe(b.field());
  });
});
