// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ClipFile } from "#/shared/api";
import { BURN_FILE_GRACE_MINUTES } from "#/shared/config";
import { ClipEditor } from "./clip-editor";
import {
  advance,
  broadcast,
  eventually,
  openTab,
  setupClipEditorTests,
  openPanelRows,
} from "../test/clip-editor-tabs";
import { ATTACHED_FILE, clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const DAY_MS = 24 * 60 * 60 * 1000;
const FILE_DAYS = TEST_SITE_LIMITS.fileLifetimeDays;

/** A file attached now, deleted by the server `FILE_DAYS` from now. */
function attachedNow(id = ATTACHED_FILE.id): ClipFile {
  const now = Date.now();
  return {
    ...ATTACHED_FILE,
    id,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + FILE_DAYS * DAY_MS).toISOString(),
  };
}

/** Opens the clip in a page of this tab, once it shows the clip's text. */
async function openLoaded() {
  const tab = openTab();
  await eventually(() => expect(tab.text()).toBe("hello"));
  return tab;
}

const untilExpiry = (file: ClipFile) => Date.parse(file.expiresAt) - Date.now();
const downloads = () => screen.queryAllByRole("button", { name: "Download" });
const DELETED = new RegExp(`Deleted automatically after ${FILE_DAYS} days`);

describe("ClipEditor files at their expiry", () => {
  it("shows a file deleted at its expiry, not a millisecond before, and says so", async () => {
    const file = attachedNow();
    world.clip = clipFixture({ expiresAt: null, files: [file] });
    const a = await openLoaded();
    expect(downloads()).toHaveLength(1);

    await advance(untilExpiry(file) - 1);
    expect(downloads()).toHaveLength(1);
    expect(a.queryText(DELETED)).toBeNull();

    await advance(1);
    await a.findText(DELETED);
    expect(downloads()).toEqual([]);
    expect(screen.queryAllByRole("button", { name: "Remove" })).toEqual([]);
    await a.findText(/A file was deleted automatically, 2 days after it was attached/);
  });

  it("shows it deleted on every page of the tab", async () => {
    const file = attachedNow();
    world.clip = clipFixture({ expiresAt: null, files: [file] });
    const a = await openLoaded();
    const again = await openLoaded(); // the same tab, as after a language switch
    expect(downloads()).toHaveLength(2);

    await advance(untilExpiry(file));
    await a.findText(DELETED);
    await again.findText(DELETED);
    expect(downloads()).toEqual([]);
  });

  it("no longer lists it once the clip loads again, the server holding it no more", async () => {
    const file = attachedNow();
    world.clip = clipFixture({ expiresAt: null, files: [file] });
    const a = await openLoaded();
    expect(downloads()).toHaveLength(1);
    await advance(untilExpiry(file));
    await a.findText(DELETED);

    world.clip = { ...world.clip, version: world.clip.version + 1 };
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.queryText(DELETED)).toBeNull());
    expect(downloads()).toEqual([]);
  });

  it("counts a deleted file no longer against the clip's files", async () => {
    const expiring = attachedNow();
    const later = (i: number) => ({
      ...attachedNow(`00000000-0000-4000-8000-00000000001${i}`),
      expiresAt: new Date(Date.now() + 2 * FILE_DAYS * DAY_MS).toISOString(),
    });
    const kept = Array.from({ length: TEST_SITE_LIMITS.maxFiles - 1 }, (_, i) => later(i));
    world.clip = clipFixture({ expiresAt: null, files: [expiring, ...kept] });
    const a = await openLoaded();
    const attach = screen.getByRole("button", { name: "Attach files" });
    expect(attach).toHaveProperty("disabled", true);
    const full = `The clip holds ${TEST_SITE_LIMITS.maxFiles} files, as many as it can. Remove one to attach another.`;
    screen.getByText(full);

    await advance(untilExpiry(expiring));
    await a.findText(DELETED);
    expect(attach).toHaveProperty("disabled", false);
    expect(screen.queryByText(full)).toBeNull();
    screen.getByText(/^Drop or paste files to attach · up to/);
    a.paste(new File(["hi"], "b.txt", { type: "text/plain" }));
    await eventually(() => expect(world.uploadBodies).toHaveLength(1));
  });

  it("counts an upload under way against the clip's files, beside those held", async () => {
    const kept = Array.from({ length: TEST_SITE_LIMITS.maxFiles - 1 }, (_, i) =>
      attachedNow(`00000000-0000-4000-8000-00000000002${i}`),
    );
    world.clip = clipFixture({ expiresAt: null, files: kept });
    const a = await openLoaded();
    const attach = screen.getByRole("button", { name: "Attach files" });
    expect(attach).toHaveProperty("disabled", false);

    // Storage never responds: the upload stays under way.
    a.paste(new File(["hi"], "b.txt", { type: "text/plain" }));
    await eventually(() => expect(world.uploadBodies).toHaveLength(1));
    expect(attach).toHaveProperty("disabled", true);
  });

  it("keeps the key while an upload is under way, the clip holding no file yet", async () => {
    world.clip = clipFixture({ expiresAt: null, files: [] });
    const a = await openLoaded();
    await openPanelRows("Encryption");
    expect(a.queryText(/Remove attached files to change encryption/)).toBeNull();

    // Storage never responds: the upload stays under way.
    a.paste(new File(["hi"], "b.txt", { type: "text/plain" }));
    await eventually(() => expect(world.uploadBodies).toHaveLength(1));
    expect(a.queryText(/Remove attached files to change encryption/)).not.toBeNull();
  });

  it("lets encryption change once its only file expired", async () => {
    const file = attachedNow();
    world.clip = clipFixture({ expiresAt: null, files: [file] });
    const a = await openLoaded();
    await openPanelRows("Encryption");
    expect(a.queryText(/Remove attached files to change encryption/)).not.toBeNull();

    await advance(untilExpiry(file));
    await a.findText(DELETED);
    expect(a.queryText(/Remove attached files to change encryption/)).toBeNull();
  });

  it("keeps a revealed clip's file downloadable to the end of its grace, past its own expiry", async () => {
    const graceMs = BURN_FILE_GRACE_MINUTES * 60_000;
    const file = { ...attachedNow(), expiresAt: new Date(Date.now() + graceMs / 2).toISOString() };
    world.clip = clipFixture({ burnAfterRead: true, isOwner: false, files: [file] });
    const view = render(<ClipEditor slug="my-clip" />);
    fireEvent.click(await within(view.container).findByRole("button", { name: /reveal/i }));
    await eventually(() => expect(downloads()).toHaveLength(1));

    await advance(graceMs / 2);
    expect(downloads()).toHaveLength(1);
    expect(screen.queryByText(DELETED)).toBeNull();
  });

  it.each([
    ["kept while in use", null, true],
    ["expiring after the file", 2 * FILE_DAYS, true],
    ["expiring before the file", FILE_DAYS / 2, false],
  ])("counts down to its deletion on a clip %s: %s", async (_, clipDays, shown) => {
    const file = attachedNow();
    const expiresAt =
      clipDays === null ? null : new Date(Date.now() + clipDays * DAY_MS).toISOString();
    world.clip = clipFixture({ expiresAt, files: [file] });
    const a = await openLoaded();
    expect(downloads()).toHaveLength(1);
    expect(a.queryText(/Deletes in/) !== null).toBe(shown);
  });
});
