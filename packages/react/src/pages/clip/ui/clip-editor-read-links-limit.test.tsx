// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { act, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { eventually, openPanelRows, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { siteTells, siteTellsNothing } from "../test/fake-api";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const body = () => within(document.body);
const MOST = TEST_SITE_LIMITS.maxLinksPerKind;
const FULL_NOTE = `A clip can have ${MOST} read-only links at once on this site. Turn one off to create another.`;

/** The panel's read-only links row, opened. */
async function readLinkRow() {
  await eventually(() => body().getByRole("button", { name: /^Read-only link/ }));
  openPanelRows("Read-only link");
  return body();
}

/** A read-only link the clip holds, as the server keeps it: the `n`th. */
const readLink = (n: number) => ({
  linkId: `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`,
  kind: "read" as const,
  secret: `AbC_-9xyzXYZ01234567${String(n).padStart(2, "0")}`,
  keyId: null,
});

/** The links the row shows, each by its group's name. */
const groups = () =>
  body()
    .queryAllByRole("group", { name: /^Read-only link \d+$/ })
    .map((group) => {
      const labelId = group.getAttribute("aria-labelledby");
      return labelId === null ? null : document.getElementById(labelId)?.textContent;
    });

describe("ClipEditor's read-only links, as many as the site lets a clip hold", () => {
  it("gives the creator each up to the site's most, then says why it gives no more", async () => {
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await readLinkRow();
    for (let n = 1; n <= MOST; n++) {
      fireEvent.click(await row.findByRole("button", { name: "Create read-only link" }));
      await eventually(() => expect(world.links).toHaveLength(n));
      await eventually(() => expect(groups()).toHaveLength(n));
    }
    expect(groups()).toEqual(["Read-only link 1", "Read-only link 2"]);
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
    row.getByText(FULL_NOTE);
    expect(row.getByRole("button", { name: /^Read-only link/ }).textContent).toContain(
      `${MOST} links`,
    );
  });

  it("turns off the link asked, the others kept, and offers one again", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1), readLink(2)];
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(2));
    const second = within(row.getByRole("group", { name: "Read-only link 2" }));
    fireEvent.click(second.getByRole("button", { name: "Turn off" }));
    // Asked of that link alone: the other keeps its own changes, unasked.
    const first = within(row.getByRole("group", { name: "Read-only link 1" }));
    first.getByRole("button", { name: "New link" });
    expect(first.queryByText("Anyone with this link can no longer open the clip.")).toBeNull();
    fireEvent.click(second.getByRole("button", { name: "Turn off" }));
    await eventually(() => expect(world.links).toEqual([readLink(1)]));
    await row.findByRole("button", { name: "Create read-only link" });
    expect(row.queryByText(FULL_NOTE)).toBeNull();
  });

  it.each([
    ["the link after it, now in its place", 2, 3, "Read-only link 2"],
    ["the one before it, when it was the last", 2, 2, "Read-only link 1"],
    ["the one before it, the last of three", 3, 3, "Read-only link 2"],
    ["the give button, when it was the only one", 1, 1, null],
  ])("hands focus to %s once the link it was on is turned off", async (_, off, held, focused) => {
    world.clip = clipFixture({ content: "hello" });
    world.links = Array.from({ length: held }, (_, i) => readLink(i + 1));
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(held));
    const asked = within(row.getByRole("group", { name: `Read-only link ${off}` }));
    fireEvent.click(asked.getByRole("button", { name: "Turn off" }));
    // Asked, the change's confirm button takes focus.
    const confirming = asked.getByRole("button", { name: "Turn off" });
    expect(document.activeElement).toBe(confirming);
    fireEvent.click(confirming);
    await eventually(() => expect(groups()).toHaveLength(held - 1));
    expect(document.activeElement).toBe(
      focused === null
        ? row.getByRole("button", { name: "Create read-only link" })
        : within(row.getByRole("group", { name: focused })).getByRole("button", {
            name: "Copy",
          }),
    );
  });

  it("gives one for a give asked twice while the first is on its way, keeping focus on it", async () => {
    world.clip = clipFixture({ content: "hello" });
    openTab();
    const row = await readLinkRow();
    const giving = await row.findByRole("button", { name: "Create read-only link" });
    act(() => giving.focus());
    fireEvent.click(giving);
    fireEvent.click(giving);
    await eventually(() => expect(groups()).toHaveLength(1));
    expect(world.links).toHaveLength(1);
    expect(document.activeElement).toBe(giving);
  });

  it.each([
    ["New link", "The link shared before stops working."],
    ["Turn off", "Anyone with this link can no longer open the clip."],
  ])(
    "focuses %s's confirm button as asked, and the button that asked once cancelled",
    async (change, words) => {
      world.clip = clipFixture({ content: "hello" });
      world.links = [readLink(1), readLink(2)];
      openTab();
      const row = await readLinkRow();
      await eventually(() => expect(groups()).toHaveLength(2));
      const second = within(row.getByRole("group", { name: "Read-only link 2" }));
      fireEvent.click(second.getByRole("button", { name: change }));
      second.getByText(words);
      expect(document.activeElement).toBe(second.getByRole("button", { name: change }));
      fireEvent.click(second.getByRole("button", { name: "Cancel" }));
      expect(second.queryByText(words)).toBeNull();
      expect(document.activeElement).toBe(second.getByRole("button", { name: change }));
      fireEvent.click(second.getByRole("button", { name: change }));
      // Escape from the confirm button, which took focus.
      fireEvent.keyDown(second.getByRole("button", { name: change }), { key: "Escape" });
      expect(document.activeElement).toBe(second.getByRole("button", { name: change }));
      expect(world.links).toEqual([readLink(1), readLink(2)]);
    },
  );

  it("hands focus to the link a give added once the give button leaves", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1)];
    openTab();
    const row = await readLinkRow();
    const giving = await row.findByRole("button", { name: "Create read-only link" });
    // Focus in link 1 first, then on the give button: the link it adds takes it, not link 1.
    const first = within(row.getByRole("group", { name: "Read-only link 1" }));
    act(() => first.getByRole("button", { name: "Copy" }).focus());
    act(() => giving.focus());
    fireEvent.click(giving);
    await eventually(() => expect(groups()).toHaveLength(2));
    const added = within(row.getByRole("group", { name: "Read-only link 2" }));
    expect(document.activeElement).toBe(added.getByRole("button", { name: "Copy" }));
  });

  it("keeps the links shown when loading them again fails", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1)];
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(1));
    world.links = [readLink(1), readLink(2)];
    world.failLinks = true;
    fireEvent.click(row.getByRole("button", { name: "Create read-only link" }));
    await row.findByRole("alert");
    await eventually(() => expect(world.gets).toBeGreaterThan(0));
    expect(groups()).toHaveLength(1);
    expect(row.queryByText("Couldn't load this clip's links.")).toBeNull();
    row.getByRole("alert");
  });

  it("gives no second where the site lets a clip hold one, and says nothing of a most", async () => {
    siteTells({ ...TEST_SITE_LIMITS, maxLinksPerKind: 1 });
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1)];
    openTab();
    const row = await readLinkRow();
    await row.findByRole("button", { name: "New link" });
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
    expect(row.queryByText(/at once on this site/)).toBeNull();
  });

  it("keeps each of a clip holding more since the site's most was lowered, and replaces one", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1), readLink(2), readLink(3)];
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(3));
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
    row.getByText(
      `A clip can have ${MOST} read-only links at once on this site, fewer than this one has. Turn some off to create another.`,
    );
    const first = within(row.getByRole("group", { name: "Read-only link 1" }));
    fireEvent.click(first.getByRole("button", { name: "New link" }));
    fireEvent.click(first.getByRole("button", { name: "New link" }));
    await eventually(() =>
      expect(world.links.map((l) => l.linkId)).not.toContain(readLink(1).linkId),
    );
    expect(world.links).toHaveLength(3);
    // In the replaced link's place: the others keep theirs, and their numbers.
    expect(world.links.slice(1)).toEqual([readLink(2), readLink(3)]);
    expect(groups()).toEqual(["Read-only link 1", "Read-only link 2", "Read-only link 3"]);
    expect(row.queryByRole("alert")).toBeNull();
  });

  it("offers one alone while the site's limits are unknown, the server refusing past them", async () => {
    siteTellsNothing();
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1)];
    openTab();
    const row = await readLinkRow();
    await row.findByRole("button", { name: "New link" });
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
    expect(row.queryByText(/at once on this site/)).toBeNull();
  });

  it("says no limit it doesn't know, whatever links the clip holds", async () => {
    siteTellsNothing();
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1), readLink(2)];
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(2));
    expect(row.queryByText(/at once on this site/)).toBeNull();
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
  });

  it("loads the links again once the server refuses one, showing those another device gave", async () => {
    world.clip = clipFixture({ content: "hello" });
    world.links = [readLink(1)];
    openTab();
    const row = await readLinkRow();
    await eventually(() => expect(groups()).toHaveLength(1));
    // Given on another device, which this tab hasn't heard of: the clip is full.
    world.links = [readLink(1), readLink(2)];
    fireEvent.click(row.getByRole("button", { name: "Create read-only link" }));
    await row.findByRole("alert");
    await eventually(() => expect(groups()).toHaveLength(2));
    expect(row.queryByRole("button", { name: "Create read-only link" })).toBeNull();
    expect(world.links).toEqual([readLink(1), readLink(2)]);
  });
});
