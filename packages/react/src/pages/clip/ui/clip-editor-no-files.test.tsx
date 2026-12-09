// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { NO_FILES } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { fireEvent, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  eventually,
  openTab,
  pastSaveDebounce,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { siteTells, siteTellsNothing } from "../test/fake-api";
import { ATTACHED_FILE, clipFixture, world } from "../test/fake-world";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const page = () => within(document.body);
const NO_FILE_STORE = { ...TEST_SITE_LIMITS, maxFiles: NO_FILES };
const FILES_OFF = MESSAGES.en.api.refusals.filesOff;
const file = () => new File(["hi"], "a.txt", { type: "text/plain" });

// Nothing here is sent, so a second page of the tab has no write of the first's to meet.
describe("ClipEditor on a site that takes no files", () => {
  beforeEach(() => siteTells(NO_FILE_STORE));

  it("offers no way to attach one", async () => {
    world.clip = clipFixture({ content: "hello", files: [] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() =>
      expect(page().queryByRole("button", { name: "Attach files" })).toBeNull(),
    );
    expect(page().queryByText(/^Drop or paste files to attach/)).toBeNull();
  });

  it("says the site takes none of one pasted, sending nothing", async () => {
    world.clip = clipFixture({ content: "hello", files: [] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.paste(file());
    await a.findText(MESSAGES.en.files.filesOff);
    await flushPending();
    expect(world.uploadBodies).toEqual([]);
    expect(world.clip?.files).toEqual([]);
  });

  it("claims one dropped, inviting no drop, and says the site takes none", async () => {
    world.clip = clipFixture({ content: "hello", files: [] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const main = page().getByRole("main");
    const dropped = { files: [file()], types: ["Files"] };
    // Claimed, so the browser never opens the file, with nothing saying to drop it here.
    expect(fireEvent.dragOver(main, { dataTransfer: dropped })).toBe(false);
    expect(page().queryByText(MESSAGES.en.clip.editor.dropFiles)).toBeNull();
    expect(fireEvent.drop(main, { dataTransfer: dropped })).toBe(false);
    await a.findText(MESSAGES.en.files.filesOff);
    await flushPending();
    expect(world.uploadBodies).toEqual([]);
    expect(world.clip?.files).toEqual([]);
  });

  it("says to shorten text too large, offering no file to move it into", async () => {
    world.clip = clipFixture({ content: "hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("a".repeat(TEST_SITE_LIMITS.maxTextBytes + 1));
    await pastSaveDebounce();
    await a.findText("Your text is over 8 KB, so it isn't being saved. Shorten it.");
    expect(page().queryByRole("button", { name: "Move text to a file" })).toBeNull();
    expect(world.saveAttempts).toBe(0);
  });

  it("lists a file stored before, counted against no limit, which its creator still removes", async () => {
    world.clip = clipFixture({ content: "hello", files: [ATTACHED_FILE] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const heading = await page().findByRole("heading", { name: /^Files/ });
    expect(heading.textContent).toBe("Files · 1");
    // Not offered to open, which the server would refuse, and says why.
    page().getByText("This site no longer takes files, so this one can't be opened.");
    expect(page().queryByRole("button", { name: "Download" })).toBeNull();
    expect(page().queryByRole("button", { name: "Preview" })).toBeNull();
    await a.removeFile();
    await eventually(() => expect(world.clip?.files).toEqual([]));
  });

  it("is refused by the server while the tab knows no limits, and says why", async () => {
    siteTellsNothing();
    world.clip = clipFixture({ content: "hello", files: [] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    page().getByRole("button", { name: "Attach files" });
    a.paste(file());
    await a.findText(MESSAGES.en.clip.files.uploadFailed(FILES_OFF));
    await flushPending();
    expect(world.uploadBodies).toEqual([]);
    expect(world.clip?.files).toEqual([]);
  });

  it("offers a file stored before while the tab knows no limits, and says why it won't open", async () => {
    siteTellsNothing();
    world.clip = clipFixture({ content: "hello", files: [ATTACHED_FILE] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    fireEvent.click(await page().findByRole("button", { name: "Download" }));
    await a.findText(FILES_OFF);
  });
});
