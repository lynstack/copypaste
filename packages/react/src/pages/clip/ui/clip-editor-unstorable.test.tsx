// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError } from "#/shared/api";
import type * as SharedConfig from "#/shared/config";
import {
  broadcast,
  eventually,
  expectConverged,
  openTab,
  pastTypingBroadcast,
  setupClipEditorTests,
} from "../test/clip-editor-tabs";
import { inAnotherTab } from "../test/fake-crypto";
import {
  appendedElsewhere,
  clipWithState,
  serverContent,
  serverText,
} from "../test/fake-server-text";
import { world } from "../test/fake-world";

// Folded after a few updates, as the appends' tests do.
vi.mock("#/shared/config", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedConfig>()),
  FOLD_AFTER_UPDATES: 3,
}));

setupClipEditorTests();

const REMOVED_ONE =
  "An invisible character that can't be saved was removed. The text you see is unchanged.";

describe("ClipEditor, with a character no clip can store", () => {
  it("shows a NUL another device appended, which an append keeps", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    a.type("hel\u0000lo!");
    await eventually(() => expect(serverText()).toBe("hel\u0000lo!"));
    expect(world.bodies.at(-1)).not.toHaveProperty("content");
    expect(a.queryText(/can't be saved/)).toBeNull();
  });

  it("removes it before a whole save, which the server would refuse, saying so", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    // Deleting a word the server holds saves the whole text.
    a.type("hel\u0000l");
    await eventually(() => expect(world.clip?.content).toBe("hell"));
    expect(world.bodies.at(-1)).toMatchObject({ content: "hell" });
    expect(world.bodies.some((body) => body.content?.includes("\u0000"))).toBe(false);
    expect(a.text()).toBe("hell");
    // The save that removed it holds the removal: nothing is left to save.
    expect(a.queryAllText(/^Saved$/)).not.toEqual([]);
    expect(a.queryAllText(/^Editing…$/)).toEqual([]);
    await a.findText(REMOVED_ONE);
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("removes it before a fold, and every page of the tab shows the text without it", async () => {
    world.clip = clipWithState();
    appendedElsewhere("a\u0000b\u0000");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("a\u0000b\u0000"));
    // Another page of the tab, as a language switch mounts.
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("a\u0000b\u0000"));
    for (const digit of "123") {
      // Typed at the end of the text as it is now: a page that folded may have removed them.
      const text = `${a.text()}${digit}`;
      a.type(text);
      // Appended as it is, until a fold removes it.
      await eventually(() => expect([text, text.replaceAll("\u0000", "")]).toContain(serverText()));
    }
    await expectConverged("ab123", a, b);
    const wholeSaves = world.bodies.filter((body) => body.content !== undefined);
    expect(wholeSaves).not.toEqual([]);
    expect(wholeSaves.filter((body) => body.content?.includes("\u0000"))).toEqual([]);
    // Told on every page of the tab, whichever of them folded.
    const told = /^2 invisible characters that can't be saved were removed\./;
    await eventually(() => expect(a.queryAllText(told)).toHaveLength(1));
    expect(b.queryAllText(told)).toHaveLength(1);
  });

  it("saves the removal again when the fold that made it fails", async () => {
    world.clip = clipWithState();
    appendedElsewhere("a\u0000b");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("a\u0000b"));
    // The first whole save, the fold's, fails as the server errs; appends go through.
    const wholeSave = vi.spyOn(api, "saveText").mockRejectedValueOnce(new ApiError(503, "refused"));
    let typed = a.text();
    // Typed until the fold, and no further: a later edit would save the whole text anyway.
    for (const digit of "123") {
      typed += digit;
      a.type(typed);
      await eventually(() => expect(serverText()).toBe(typed));
      if (wholeSave.mock.calls.length > 0) break;
    }
    expect(wholeSave).toHaveBeenCalledOnce();
    await eventually(() => expect(world.bodies.at(-1)?.content).toBe(typed.replace("\u0000", "")));
    expect(a.text()).toBe(typed.replace("\u0000", ""));
  });

  it("saves the removal as it is when the change of encryption that made it is refused", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    vi.spyOn(api, "rekey").mockRejectedValueOnce(
      new ApiError(409, "refused", { code: "encryption" }),
    );
    await a.encrypt("s3cret");
    await eventually(() => expect(world.bodies.at(-1)?.content).toBe("hello"));
    expect(world.clip?.encrypted).toBe(false);
    expect(serverText()).toBe("hello");
  });

  it("tells the page shown now when the page closing removed it in its last save", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hel\u0000lo"));
    // The page a language switch mounts, while the old one still holds an edit to save.
    const shown = openTab();
    await eventually(() => expect(shown.text()).toBe("hel\u0000lo"));
    old.type("hel\u0000l");
    old.close();
    await eventually(() => expect(world.clip?.content).toBe("hell"));
    await shown.findText(REMOVED_ONE);
    await eventually(() => expect(shown.text()).toBe("hell"));
  });

  it("sends the removal to the other devices live, as an edit of its own", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    const b = inAnotherTab(openTab);
    await eventually(() => expect(world.members.size).toBe(2));
    await eventually(() => expect(b.text()).toBe("hel\u0000lo"));
    a.type("hel\u0000l");
    await pastTypingBroadcast();
    world.sent.length = 0;
    await eventually(() => expect(world.clip?.content).toBe("hell"));
    await pastTypingBroadcast();
    expect(world.sent.filter((m) => m.event === "update")).toHaveLength(1);
    await eventually(() => expect(b.text()).toBe("hell"));
  });

  it("copies the text into a new clip without it, which the new clip's page says", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    world.clip = null; // expired
    a.type("hel\u0000lo!");
    await a.findText(/expired or was deleted/i);
    fireEvent.click(
      await eventually(() =>
        within(document.body).getByRole("button", { name: "Save as a new clip" }),
      ),
    );
    await eventually(() => expect(serverContent()).toBe("hello!"));
    const copied = world.slugs.at(-1) ?? "";
    // Opened once the copy is done, as the page goes to its link.
    await eventually(() => expect(window.location.hash).toBe(`#${copied}`));
    expect(window.location.pathname).toBe("/clip");
    expect(a.queryText(/can't be saved/)).toBeNull();
    const copy = openTab(copied);
    await copy.findText(REMOVED_ONE);
  });

  it("says nothing on the new clip's page when the copy held none", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // expired
    a.type("hello!");
    await a.findText(/expired or was deleted/i);
    fireEvent.click(
      await eventually(() =>
        within(document.body).getByRole("button", { name: "Save as a new clip" }),
      ),
    );
    await eventually(() => expect(serverContent()).toBe("hello!"));
    await eventually(() => expect(window.location.hash).toBe(`#${world.slugs.at(-1)}`));
    const copy = openTab(world.slugs.at(-1));
    await eventually(() => expect(copy.text()).toBe("hello!"));
    expect(copy.queryText(/can't be saved/)).toBeNull();
  });

  it("removes it before the text is saved under a new key", async () => {
    world.clip = clipWithState();
    appendedElsewhere("hel\u0000lo");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    expect(serverText()).toBe("hello");
    await a.findText(REMOVED_ONE);
  });

  it("removes one an append brought to an encrypted clip before a whole save of it", async () => {
    world.clip = clipWithState();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    appendedElsewhere("hel\u0000lo");
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.text()).toBe("hel\u0000lo"));
    a.type("hel\u0000l");
    await eventually(() => expect(serverText()).toBe("hell"));
    expect(world.clip?.content).toMatch(/^enc/);
    await a.findText(REMOVED_ONE);
  });
});
