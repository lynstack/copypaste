// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ClipFile } from "#/shared/api";
import { MESSAGES } from "#/shared/i18n";
import {
  broadcast,
  editorField,
  eventually,
  openTab,
  selectIn,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { siteTells } from "../test/fake-api";
import { serverText, serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const tooLarge = "a".repeat(TEST_SITE_LIMITS.maxTextBytes + 1);

const fileFixture = (i: number): ClipFile => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  name: `file-${i}.txt`,
  mime: "text/plain",
  size: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
  wrappedKey: null,
});

describe("ClipEditor text size", () => {
  it("doesn't send text over the limit, and says why", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    await pastSaveDebounce();
    expect(world.saveAttempts).toBe(0);
    await a.findText(/isn't being saved/i);
    expect(serverContent()).toBe("hello");
    // Said once, politely, by the save status: the banner reads nothing to interrupt typing.
    expect(announcedLines("assertive")).toEqual([]);
    expect(announcedLines("polite")).toEqual([MESSAGES.en.clip.save.notSavedTooLarge]);
  });

  it("doesn't append words that take the text over the limit, and says why", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Typed after the text, deleting none of it: an append would carry it.
    a.type(`hello${tooLarge}`);
    await pastSaveDebounce();
    expect(world.saveAttempts).toBe(0);
    await a.findText(/isn't being saved/i);
    expect(serverContent()).toBe("hello");
  });

  it("keeps text over the limit in the open editor, offering none of it to copy", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    await pastSaveDebounce();
    await a.findText(/isn't being saved/i);
    expect(a.hasRescueBanner()).toBe(false);
    expect(a.text()).toBe(tooLarge);
  });

  it("keeps text over the limit on screen once the clip ends, offering no move to a file", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    await a.findText(/isn't being saved/i);
    world.clip = null;
    broadcast({ event: "deleted", payload: {} });

    await a.findText(/this clip was deleted/i);
    expect(a.queryText(/isn't being saved/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Move text to a file" })).toBeNull();
    expect(a.text()).toBe(tooLarge);
  });

  it("saves again once the text fits", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    await pastSaveDebounce();
    a.type("short again");
    await eventually(() => expect(serverContent()).toBe("short again"));
    expect(a.queryText(/isn't being saved/i)).toBeNull();
  });

  it("moves text too large to save into a file, and out of the editor once it's uploaded", async () => {
    world.storageAnswers = true;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    const move = await eventually(() =>
      screen.getByRole("button", { name: "Move text to a file" }),
    );
    move.focus();
    fireEvent.click(move);

    await eventually(() => expect(a.text()).toBe(""));
    expect(await world.uploadBodies[0]?.text()).toBe(tooLarge);
    await eventually(() => expect(serverContent()).toBe(""));
    await a.findText(/moved into text-.*\.txt/i);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Attached/ }));
  });

  it("keeps the text in the editor until the file is uploaded, and when it fails", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );
    await eventually(() => expect(world.uploadBodies).toHaveLength(1));
    await pastSaveDebounce();
    expect(a.text()).toBe(tooLarge);
    fireEvent.click(screen.getByRole("button", { name: /moving text to a file/i }));
    await flushPending();
    expect(world.uploadBodies).toHaveLength(1);
    expect(serverContent()).toBe("hello");
  });

  it("keeps the text when its upload fails, and offers the move again", async () => {
    world.failUpload = 500;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );

    await a.findText(/upload failed/i);
    expect(a.text()).toBe(tooLarge);
    screen.getByRole("button", { name: "Move text to a file" });
    expect(serverContent()).toBe("hello");
  });

  it("creates a new clip empty to move text too large into it", async () => {
    world.clip = null;
    world.storageAnswers = true;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );

    await eventually(() => expect(a.text()).toBe(""));
    expect(world.uploadBodies).toHaveLength(1);
    expect(world.clip).toMatchObject({ content: "" });
  });

  it("creates no clip while its text is too large, and offers the text when the editor closes", async () => {
    world.clip = null;
    const old = openTab();
    await old.findText(/not saved yet/i);
    old.type(tooLarge);
    await pastSaveDebounce();
    expect(world.saveAttempts).toBe(0);
    old.close();

    const reopened = openTab();
    await reopened.findText(/not saved yet/i);
    expect(await reopened.copyRescued()).toBe(tooLarge);
    expect(world.clip).toBeNull();
  });

  it("leaves a clip another device created first as it is, and offers the text to copy", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    world.clip = clipFixture({ content: "theirs" });
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );

    // One notice says what this refusal left out: the text offered to copy, and the file.
    await a.findText(/your text and files weren't added/);
    expect(a.queryText(/files weren't attached/)).toBeNull();
    expect(await a.copyRescued()).toBe(tooLarge);
    expect(serverContent()).toBe("theirs");
    expect(world.bodies.at(-1)).toMatchObject({ content: "", createOnly: true });
    expect(world.uploadBodies).toHaveLength(0);
    await eventually(() => expect(a.text()).toBe("theirs"));
  });

  it("says once what a clip another device created under another key left out", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type(tooLarge);
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:theirs" });
    const answerLoads = holdAt("getGate");
    // The fetch its creation's message asks for, and the one the refused create asks for, race.
    broadcast({ event: "changed", payload: {} });
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );
    await eventually(() => expect(world.bodies.at(-1)).toMatchObject({ createOnly: true }));
    await answerLoads();

    await a.findText(/enter the passphrase/i);
    await a.findText(/your text and files weren't added/);
    expect(a.queryText(/files weren't attached/)).toBeNull();
    expect(await a.copyRescued()).toBe(tooLarge);
    expect(world.uploadBodies).toHaveLength(0);
  });

  it("says files weren't attached to a clip another device created first, with no text to offer", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    world.clip = clipFixture({ content: "theirs" });
    a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));

    await a.findText(/files weren't attached/);
    expect(a.hasRescueBanner()).toBe(false);
    expect(world.uploadBodies).toHaveLength(0);
    await eventually(() => expect(a.text()).toBe("theirs"));
  });

  it("says the clip wasn't created, not that another device took the name, on another conflict", async () => {
    world.clip = null;
    world.failSave = 409;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));

    await a.findText(/Couldn't create the clip, so the files weren't attached/);
    expect(a.queryText(/created this clip first/)).toBeNull();
    expect(world.clip).toBeNull();
    expect(world.uploadBodies).toHaveLength(0);
  });

  it("offers no words to copy when the text was erased before a file found the name taken", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.type("a");
    a.type(""); // erased before it was saved
    world.clip = clipFixture({ content: "theirs" });
    a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));

    await a.findText(/files weren't attached/);
    expect(a.hasRescueBanner()).toBe(false);
    await eventually(() => expect(a.text()).toBe("theirs"));
  });

  it("keeps edits made while the text uploads, and says so", async () => {
    world.failUpload = 500;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );
    await a.findText(/upload failed/i);

    a.type(`${tooLarge}b`);
    world.failUpload = null;
    world.storageAnswers = true;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await a.findText(/edits made since are still here/i);
    expect(a.text()).toBe(`${tooLarge}b`);
  });

  it("keeps the text when it can't be moved into a file", async () => {
    world.clip = clipFixture({
      files: Array.from({ length: TEST_SITE_LIMITS.maxFiles }, (_, i) => fileFixture(i)),
    });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type(tooLarge);
    fireEvent.click(
      await eventually(() => screen.getByRole("button", { name: "Move text to a file" })),
    );

    await a.findText(/holds up to/i);
    expect(world.uploadBodies).toHaveLength(0);
    expect(a.text()).toBe(tooLarge);
    await eventually(() => screen.getByRole("button", { name: "Move text to a file" }));
  });

  it("sends nothing alongside a running save when the page is hidden with text too large", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const answerFirst = holdMarked("slow", "first");
    a.type("first");
    await eventually(() => expect(serverText()).toBe("first"));
    a.type(tooLarge);

    hidePage();
    try {
      await pastSaveDebounce();
      // Only the save that was running.
      expect(world.bodies).toHaveLength(1);
    } finally {
      await answerFirst();
    }
  });

  describe("over a limit the site lowered after the tab learned it", () => {
    /** The site's limit now: half what the tab was told. */
    const LOWERED = { ...TEST_SITE_LIMITS, maxTextBytes: TEST_SITE_LIMITS.maxTextBytes / 2 };
    const overLowered = "b".repeat(LOWERED.maxTextBytes + 1);

    it("keeps the words the server refused, learns the limit, and offers them on closing", async () => {
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      siteTells(LOWERED);
      old.type(overLowered);
      await old.findText(/isn't being saved/i);
      // Once with its state, and once the text alone, which is over the limit itself.
      expect(world.saveAttempts).toBe(2);
      expect(serverContent()).toBe("hello");
      old.close();

      const reopened = openTab();
      await eventually(() => expect(reopened.text()).toBe("hello"));
      expect(await reopened.copyRescued()).toBe(overLowered);
    });
  });

  it("offers text that was too large to save when the editor closes later", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    old.type(tooLarge);
    await pastSaveDebounce(); // the save was skipped
    old.close();

    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("hello"));
    expect(await reopened.copyRescued()).toBe(tooLarge);
  });

  it("offers a closed editor's text that was too large to save", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    old.type(tooLarge);
    old.close();

    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("hello"));
    expect(await reopened.copyRescued()).toBe(tooLarge);
    expect(world.saveAttempts).toBe(0);
  });

  describe("pasting text too large for the clip", () => {
    const pasteText = (text: string) =>
      fireEvent.paste(screen.getByRole("textbox", { name: "Clip content" }), {
        clipboardData: { files: [], types: ["text/plain"], getData: () => text },
      });
    const json = JSON.stringify({ items: "x".repeat(TEST_SITE_LIMITS.maxTextBytes) });

    it("attaches it as a file named for its content, and keeps the text as it was", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      pasteText(json);

      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      expect(await world.uploadBodies[0]?.text()).toBe(json);
      expect(a.text()).toBe("hello");
      await a.findText(/attached as text-.*\.json/);
    });

    it("creates a new clip to attach it to", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      pasteText(json);

      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      expect(world.clip).toMatchObject({ content: "" });
    });

    it("pastes text that fits as text", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      pasteText("x".repeat(TEST_SITE_LIMITS.maxTextBytes - "hello".length));
      await flushPending();
      expect(a.text()).toHaveLength(TEST_SITE_LIMITS.maxTextBytes);
      expect(world.uploadBodies).toHaveLength(0);
    });

    it("pastes into text already too large as text", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      a.type(tooLarge);
      pasteText("x");
      await flushPending();
      expect(a.text()).toHaveLength(tooLarge.length + 1);
      expect(world.uploadBodies).toHaveLength(0);
    });

    it("attaches a paste that replaces the selection only when the result is too large", async () => {
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      const field = editorField(document.body);
      const almost = "y".repeat(TEST_SITE_LIMITS.maxTextBytes - 2);
      selectIn(field, 5, 5);
      pasteText(almost);
      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      expect(a.text()).toBe("hello");

      selectIn(field, 0, 5); // "hello" is replaced
      pasteText(almost);
      expect(a.text()).toBe(almost);
      await flushPending();
      expect(world.uploadBodies).toHaveLength(1);
    });

    it("says so when it can't be attached", async () => {
      world.clip = clipFixture({
        files: Array.from({ length: TEST_SITE_LIMITS.maxFiles }, (_, i) => fileFixture(i)),
      });
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      pasteText(json);

      await a.findText(/holds up to/i);
      expect(world.uploadBodies).toHaveLength(0);
    });
  });

  describe("attaching to a clip that doesn't exist yet", () => {
    const png = (name: string) => new File(["x"], name, { type: "image/png" });

    it("saves text that fits first, as before", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      a.type("mine");
      a.paste(png("a.png"));
      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      expect(world.clip).toMatchObject({ content: "mine" });
      expect(world.bodies.some((b) => b.createOnly)).toBe(false);
    });

    it("attaches files pasted quickly one after another to the clip the first one creates", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      const answer = holdMarked("slow", "");
      a.paste(png("a.png"));
      a.paste(png("b.png"));
      await flushPending();
      world.slow = null;
      await answer();

      await eventually(() => expect(world.uploadBodies).toHaveLength(2));
      expect(world.bodies.filter((b) => b.createOnly)).toHaveLength(1);
      expect(a.queryText(/another device created/i)).toBeNull();
    });

    it("creates it empty with burn after read, when that was turned on first", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      a.paste(png("a.png"));
      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      expect(world.bodies.at(-1)).toMatchObject({ createOnly: true, burnAfterRead: true });
    });

    it("creates it empty and encrypted, when encryption was turned on first", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.encrypt("correct horse");
      a.paste(png("a.png"));
      await eventually(() => expect(world.uploadBodies).toHaveLength(1));
      const body = world.bodies.at(-1);
      expect(body).toMatchObject({ createOnly: true, encrypted: true });
      expect(body?.keyId).toEqual(expect.any(String));
      expect(body?.content).not.toBe("");
    });
  });
});
