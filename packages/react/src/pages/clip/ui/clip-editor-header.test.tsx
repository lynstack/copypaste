// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  eventually,
  openPanelRows,
  openShareMenu,
  openTab,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const menu = () => within(screen.getByRole("dialog", { name: "Share this clip" }));

describe("ClipEditor's header from `lg`", () => {
  it("shows the link's QR code on a page of the share menu, and goes back", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openShareMenu();
    const user = setupUser();
    await user.click(menu().getByRole("button", { name: /^Scan to open/ }));
    await eventually(() => menu().getByRole("img"));
    await user.click(menu().getByRole("button", { name: "Back" }));
    menu().getByRole("button", { name: /^Read-only links/ });
  });

  it("hands the link to the system's share sheet where there is one", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, "share");
    });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openShareMenu();
    await setupUser().click(menu().getByRole("button", { name: /^Share to an app/ }));
    expect(share).toHaveBeenCalledExactlyOnceWith({
      url: expect.stringContaining("/clip#my-clip"),
      title: expect.any(String),
    });
  });

  it("says nothing when the system's share sheet is dismissed", async () => {
    const share = vi.fn(() => Promise.reject(new DOMException("Dismissed", "AbortError")));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, "share");
    });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openShareMenu();
    await setupUser().click(menu().getByRole("button", { name: /^Share to an app/ }));
    expect(share).toHaveBeenCalledOnce();
    menu().getByRole("button", { name: /^Share to an app/ });
  });

  it("closes a panel on Escape pressed outside a confirm", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openPanelRows("Encryption");
    const panel = screen.getByRole("dialog", { name: "Encryption" });
    within(panel).getByRole("button", { name: "Turn on" }).focus();
    await setupUser().keyboard("{Escape}");
    await eventually(() => expect(screen.queryByRole("dialog", { name: "Encryption" })).toBeNull());
  });

  it("cancels only a confirm in its panel on Escape, the panel staying open", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-000000000001",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456701",
        keyId: null,
      },
    ];
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openPanelRows("Read-only link");
    const user = setupUser();
    await user.click(await menu().findByRole("button", { name: "Turn off" }));
    await eventually(() => menu().getByText("Anyone with this link can no longer open the clip."));
    await user.keyboard("{Escape}");
    await eventually(() =>
      expect(menu().queryByText("Anyone with this link can no longer open the clip.")).toBeNull(),
    );
    menu().getByRole("button", { name: "Turn off" });
  });

  it("says a clip that burns after reading has no links to give", async () => {
    world.clip = clipFixture({ content: "hello", burnAfterRead: true, isOwner: true });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openShareMenu();
    menu().getByText(/has no read-only or write-only links/);
    expect(menu().queryByRole("button", { name: /^Read-only links/ })).toBeNull();
  });

  it("names the share menu's button for the links that are on", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [
      {
        linkId: "77777777-7777-4777-8777-000000000001",
        kind: "read",
        secret: "AbC_-9xyzXYZ0123456701",
        keyId: null,
      },
    ];
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => screen.getByRole("button", { name: "More ways to share, links on" }));
  });

  it("asks once more before deleting, and goes back to More when canceled", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("button", { name: /^Delete clip\s*For everyone/ }));
    screen.getByText("Delete for everyone?");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    screen.getByRole("button", { name: /^Delete clip\s*For everyone/ });
    expect(world.clip).not.toBeNull();
  });

  it("cancels only the delete's confirm on Escape, More staying open", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("button", { name: /^Delete clip\s*For everyone/ }));
    screen.getByRole("button", { name: "Cancel" }).focus();
    await user.keyboard("{Escape}");
    // Its line back in a panel still open: closing More would have hidden both.
    await eventually(() => {
      expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe(
        "true",
      );
      within(screen.getByRole("dialog", { name: "More" })).getByRole("button", {
        name: /^Delete clip\s*For everyone/,
      });
    });
    expect(world.clip).not.toBeNull();
  });
});
