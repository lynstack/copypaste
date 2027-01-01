// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eventually, openTab, setupClipEditorTests, setupUser } from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import { clipFixture, encryptedClip, world } from "../test/fake-world";

setupClipEditorTests();

/** A phone's screen: below `lg`, where the settings are a sheet behind the bottom bar's button. */
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

const sheet = () => within(screen.getByRole("dialog", { name: "Clip settings" }));

/** Opens the first page's settings' sheet from its bottom bar, as a person taps its button. */
async function openSheet() {
  await setupUser().click(
    screen.getAllByRole("button", { name: /^Clip settings/ })[0] as HTMLElement,
  );
  return eventually(() => sheet());
}

/** The sheet's rows' lines, by the name each starts with, in their order. */
const rowNames = () =>
  sheet()
    .getAllByRole("button")
    .filter((button) => button.closest("[data-settings-row]") !== null)
    .map((button) => button.textContent);

describe("ClipEditor's settings on a phone", () => {
  it("holds the settings in a sheet, in the header's order, with no buttons in the header", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(screen.queryByRole("button", { name: /^Encryption/ })).toBeNull();
    await openSheet();
    const names = rowNames();
    expect(names.map((name) => name?.split(/Off|On|Only|For|\d/)[0])).toEqual([
      "Encryption",
      "Read-only links",
      "Write-only links",
      "Devices",
      "Delete clip",
    ]);
    sheet().getByRole("switch", { name: /burn after read/i });
  });

  it("turns burn after read on from its row", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    await setupUser().click(sheet().getByRole("switch", { name: /burn after read/i }));
    await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
  });

  it("gives a read-only link from its row", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Read-only links/ }));
    await user.click(await sheet().findByRole("button", { name: "Create read-only link" }));
    await eventually(() => expect(world.links).toHaveLength(1));
  });

  it("keeps the key on this device from the encryption row, once the tab holds it", async () => {
    handOverKey();
    world.clip = encryptedClip();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await user.click(
      await eventually(() => sheet().getByRole("switch", { name: /remember on this device/i })),
    );
    await eventually(() => expect(world.storedKeys.has("my-clip")).toBe(true));
  });

  it("shows anyone else how the clip opens, and keeps its key from there", async () => {
    handOverKey();
    world.clip = { ...encryptedClip(), isOwner: false };
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    await setupUser().click(sheet().getByRole("button", { name: /^Encryption/ }));
    await eventually(() => sheet().getByText("Opens with: Passphrase"));
    sheet().getByRole("switch", { name: /remember on this device/i });
    expect(sheet().queryByRole("button", { name: "Remove encryption" })).toBeNull();
  });

  it("opens the devices' row from live sync's badge", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await setupUser().click(await screen.findByRole("button", { name: /^Live/ }));
    const devices = await eventually(() => sheet().getByRole("button", { name: /^Devices/ }));
    expect(devices.getAttribute("aria-expanded")).toBe("true");
  });

  it("counts the devices in their row, each shown", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(2));
    await openSheet();
    await eventually(() =>
      expect(sheet().getByRole("button", { name: /^Devices/ }).textContent).toContain("2 devices"),
    );
  });

  it("keeps focus in the sheet as encryption turned on takes its form away", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await user.type(
      await eventually(() => sheet().getByLabelText("Passphrase")),
      "correct horse battery{Enter}",
    );
    await eventually(() => expect(sheet().queryByLabelText("Passphrase")).toBeNull());
    await eventually(() =>
      expect(
        screen.getByRole("dialog", { name: "Clip settings" }).contains(document.activeElement),
      ).toBe(true),
    );
  });

  it("deletes the clip from the sheet's last row, asked once more", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Delete clip\s*For everyone/ }));
    await user.click(await eventually(() => sheet().getByRole("button", { name: "Delete clip" })));
    await eventually(() => expect(world.clip).toBeNull());
  });
});
