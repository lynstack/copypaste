// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, render, within } from "@testing-library/react";
import { Activity } from "react";
import { describe, expect, it } from "vitest";
import { ClipEditor } from "./clip-editor";
import {
  pastSaveDebounce,
  pastTypingBroadcast,
  broadcast,
  closeWhileSaveFails,
  editorField,
  editorText,
  typeInto,
  openTab,
  openTwoTabs,
  sentText,
  settle,
  setupClipEditorTests,
  setupUser,
  eventually,
  openPanelRows,
} from "../test/clip-editor-tabs";
import {
  savedElsewhere,
  sentToServerInPlain,
  serverText,
  serverContent,
} from "../test/fake-server-text";
import { clipFixture, world, storedClip } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";
import { flushPending, pastLongestSaveRetry } from "../test/waits";
import { withinTab } from "../test/within-tab";

setupClipEditorTests();

describe("ClipEditor saving as the page hides", () => {
  it("sends the newest words at once when the page is hidden while a save runs", async () => {
    const { a } = await openTwoTabs();
    const answerFirst = holdMarked("slow", "first");
    a.type("first");
    await eventually(() => expect(serverText()).toBe("first"));
    a.type("first and last");

    hidePage();
    try {
      // The save in flight has no response: only the one sent beside it can have committed these.
      await eventually(() => expect(serverText()).toBe("first and last"));
      expect(world.bodies.at(-1)).toMatchObject({ mustExist: true });
    } finally {
      await answerFirst();
    }
  });

  it("sends a closed editor's newest words at once when the page is hidden while its save runs", async () => {
    const { a } = await openTwoTabs();
    const answerFirst = holdMarked("slow", "first");
    a.type("first");
    await eventually(() => expect(serverText()).toBe("first"));
    a.type("first and last");
    a.close();

    hidePage();
    try {
      await eventually(() => expect(serverText()).toBe("first and last"));
      expect(world.bodies.at(-1)).toMatchObject({ mustExist: true });
    } finally {
      await answerFirst();
    }
  });

  it("never saves alongside over a clip made again under the name it missed", async () => {
    const { a } = await openTwoTabs();
    const answerFirst = holdMarked("slow", "first");
    a.type("first");
    await eventually(() => expect(serverText()).toBe("first"));
    a.type("first and more");
    // At the running save's version, committed though its response hasn't arrived yet.
    world.clip = clipFixture({ content: "theirs", createdAt: "2026-02-01T00:00:00.000Z" });
    const sent = world.bodies.length;

    hidePage();
    try {
      await eventually(() => expect(world.bodies.length).toBeGreaterThan(sent));
      await flushPending();
      expect(serverContent()).toBe("theirs");
    } finally {
      await answerFirst();
    }
  });

  // Two guards keep this text in, each enough alone: the lock clears the doc
  // (`ClipDisplay`), and `keptBack` refuses text for a clip shown encrypted. Fails with both off.
  it("sends nothing alongside a running save once the clip was encrypted elsewhere", async () => {
    const { a } = await openTwoTabs();
    const answerFirst = holdMarked("slow", "first");
    a.type("first");
    await eventually(() => expect(serverText()).toBe("first"));
    a.type("first and more");
    world.clip = clipFixture({
      encrypted: true,
      keyId: "theirkeyidtheirk",
      content: "enc:x",
      version: 9,
    });
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);
    const sent = world.bodies.length;

    hidePage();
    try {
      await pastSaveDebounce();
      expect(sentToServerInPlain(sent, "more")).toEqual([]);
      expect(await a.copyRescued()).toBe("first and more");
    } finally {
      await answerFirst();
    }
  });

  it("sends nothing in plain alongside while this tab turns encryption on", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const answer = holdAt("settingGate");
    const encrypting = a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    a.type("hello SECRETX");
    await pastSaveDebounce(); // its save waits behind the encryption change
    a.type("hello SECRETX SECRETY");

    hidePage();
    try {
      await flushPending();
    } finally {
      await answer();
    }
    await encrypting;
    await eventually(() => expect(serverContent()).toBe("enc:hello SECRETX SECRETY"));
    expect(sentToServerInPlain(0, "SECRET")).toEqual([]);
  });

  it("offers words once more, not twice, for an editor hidden and shown again", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.clip = {
      ...storedClip(),
      content: "newer text",
      version: storedClip().version + 1,
    };
    await pastLongestSaveRetry();
    const editor = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ClipEditor slug="my-clip" />
      </Activity>
    );
    const { container, rerender } = render(editor("visible"));
    const copy = () => within(container).getByRole("button", { name: "Copy my changes" });
    await eventually(() => copy());
    rerender(editor("hidden"));
    await flushPending();
    rerender(editor("visible"));
    await flushPending();

    await setupUser().click(copy());
    expect(await settle(navigator.clipboard.readText())).toBe("old words");
  });

  describe("an editor hidden and shown again (React's <Activity>)", () => {
    const editor = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ClipEditor slug="my-clip" />
      </Activity>
    );
    /** Types `words`, hides the editor while their save fails, and shows it again. */
    async function hideWhileSaveFails(words: string, meanwhile: () => void = () => {}) {
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      world.failSave = 503;
      world.failSaveRetryAfterMs = 60_000;
      act(() => {
        field().focus();
      });
      typeInto(field(), words);
      view.rerender(editor("hidden"));
      await eventually(() => expect(world.saveAttempts).toBe(1));
      world.failSave = null;
      meanwhile();
      view.rerender(editor("visible"));
      await flushPending();
      return { text: () => editorText(field()), container: view.container };
    }

    it("sends typing to the other devices again after it was hidden mid-broadcast", async () => {
      const view = render(editor("visible"));
      openTab();
      const field = () => editorField(view.container);
      await eventually(() => expect(world.members.size).toBe(2));
      await eventually(() => expect(editorText(field())).toBe("hello"));
      typeInto(field(), "typed before hiding");
      view.rerender(editor("hidden")); // before the typing went out
      await eventually(() => expect(world.members.size).toBe(1));
      view.rerender(editor("visible"));
      await eventually(() => expect(world.members.size).toBe(2));

      typeInto(field(), "new words once shown");
      await pastTypingBroadcast();
      expect(sentText("new words once shown")).toBe(true);
    });

    it("catches up on words saved elsewhere while it was hidden", async () => {
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      view.rerender(editor("hidden"));
      await flushPending();
      world.clip = {
        ...storedClip(),
        content: "newer text",
        version: storedClip().version + 1,
      };
      view.rerender(editor("visible"));
      await eventually(() => expect(editorText(field())).toBe("newer text"));
    });

    it("catches up on words saved elsewhere while hidden, with live sync full", async () => {
      world.channelFull = true;
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      view.rerender(editor("hidden"));
      await flushPending();
      world.clip = {
        ...storedClip(),
        content: "newer text",
        version: storedClip().version + 1,
      };
      view.rerender(editor("visible"));
      await eventually(() => expect(editorText(field())).toBe("newer text"));
    });

    it("shows a sealed clip burned while it was hidden as gone", async () => {
      world.clip = clipFixture({ burnAfterRead: true, isOwner: false });
      const view = render(editor("visible"));
      await eventually(() => within(view.container).getByRole("button", { name: /reveal/i }));
      view.rerender(editor("hidden"));
      await flushPending();
      world.clip = null;
      view.rerender(editor("visible"));
      await eventually(() => within(view.container).getByText(/Not saved yet/));
    });

    it("shows the newer text and offers its own when they are given up while hidden", async () => {
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      world.clip = {
        ...storedClip(),
        content: "newer text",
        version: storedClip().version + 1,
      };
      typeInto(field(), "my words");
      view.rerender(editor("hidden"));
      await pastLongestSaveRetry(); // its text refused as stale and rescued, all while hidden
      view.rerender(editor("visible"));
      await eventually(() => expect(editorText(field())).toBe("newer text"));

      expect(serverContent()).toBe("newer text");
      await setupUser().click(
        within(view.container).getByRole("button", { name: "Copy my changes" }),
      );
      expect(await settle(navigator.clipboard.readText())).toBe("my words");
    });

    it("shows the server's text and offers its own when they are refused while hidden", async () => {
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      world.failSave = 400;
      typeInto(field(), "my words");
      view.rerender(editor("hidden"));
      await eventually(() => expect(world.saveAttempts).toBe(1)); // refused, its text rescued while hidden
      world.failSave = null;
      view.rerender(editor("visible"));
      await pastLongestSaveRetry();

      // Rescued for copying, the text is no longer the editor's: it shows what the server holds.
      expect(editorText(field())).toBe("hello");
      expect(serverContent()).toBe("hello");
      await setupUser().click(
        within(view.container).getByRole("button", { name: "Copy my changes" }),
      );
      expect(await settle(navigator.clipboard.readText())).toBe("my words");
    });

    it("offers words typed on an unused name that the home page created meanwhile", async () => {
      world.clip = null;
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => within(view.container).getByText(/Not saved yet/));
      world.failSave = 503;
      world.failSaveRetryAfterMs = 60_000;
      typeInto(field(), "early words");
      view.rerender(editor("hidden"));
      await eventually(() => expect(world.saveAttempts).toBe(1));
      world.failSave = null;
      world.clip = clipFixture({ content: "theirs" });
      view.rerender(editor("visible"));
      await eventually(() => expect(editorText(field())).toBe("theirs"));
      await setupUser().click(
        within(view.container).getByRole("button", { name: "Copy my changes" }),
      );
      expect(await settle(navigator.clipboard.readText())).toBe("early words");
    });

    it("keeps its words on screen and saves them", async () => {
      const shown = await hideWhileSaveFails("my words");
      expect(shown.text()).toBe("my words");
      await pastLongestSaveRetry();
      expect(serverContent()).toBe("my words");
      expect(shown.text()).toBe("my words");
    });

    it("merges its words with newer ones saved while it was hidden", async () => {
      const shown = await hideWhileSaveFails("hello, my words", () => {
        world.clip = savedElsewhere("newer: hello");
      });
      await pastLongestSaveRetry();
      expect(serverContent()).toBe("newer: hello, my words");
      expect(shown.text()).toBe("newer: hello, my words");
    });

    it("merges its words when a stale refusal is checked after it is shown again", async () => {
      const view = render(editor("visible"));
      const field = () => editorField(view.container);
      await eventually(() => expect(editorText(field())).toBe("hello"));
      // Saved elsewhere, unheard here: the save sent on hiding is refused as stale.
      world.clip = savedElsewhere("newer: hello");
      const answerCheck = holdAt("getGate");
      typeInto(field(), "hello, my words");
      view.rerender(editor("hidden"));
      await eventually(() => expect(world.gets).toBeGreaterThan(1)); // the check is waiting
      view.rerender(editor("visible"));
      await flushPending();
      await answerCheck();
      await pastLongestSaveRetry();

      expect(serverContent()).toBe("newer: hello, my words");
      expect(editorText(field())).toBe("newer: hello, my words");
    });

    /** Renders the editor, deletes its clip from it, and hides it while `meanwhile` runs. */
    async function hideAfterDeleting(meanwhile: () => void = () => {}) {
      const view = render(editor("visible"));
      const page = withinTab(view.container);
      await eventually(() => expect(editorText(editorField(view.container))).toBe("hello"));
      const user = setupUser();
      await openPanelRows("More", view.container);
      await user.click(page.getByRole("button", { name: /^Delete clip\s*For everyone/ }));
      await user.click(page.getByRole("button", { name: "Delete clip" }));
      await page.findByText(/you deleted this clip/i);
      view.rerender(editor("hidden"));
      await flushPending();
      meanwhile();
      view.rerender(editor("visible"));
      return { page, field: () => editorField(view.container) };
    }

    it("opens the name afresh, unused, when shown again after its clip was deleted", async () => {
      const { page, field } = await hideAfterDeleting();

      await page.findByText(/not saved yet · type to create it/i);
      expect(page.queryByText(/you deleted this clip/i)).toBeNull();
      typeInto(field(), "a new clip");
      await eventually(() => expect(serverText()).toBe("a new clip"));
    });

    it("shows the clip made under the name meanwhile when shown again after deleting", async () => {
      const { page, field } = await hideAfterDeleting(() => {
        world.clip = clipFixture({ content: "theirs", createdAt: "2026-02-01T00:00:00.000Z" });
      });

      await eventually(() => expect(editorText(field())).toBe("theirs"));
      expect(page.queryByText(/you deleted this clip/i)).toBeNull();
    });
  });
});
