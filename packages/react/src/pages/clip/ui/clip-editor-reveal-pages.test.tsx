// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BURN_FILE_GRACE_MINUTES } from "#/shared/config";
import { MESSAGES } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import { ClipEditor } from "./clip-editor";
import { ClipDisplay } from "../model/session/clip-display";
import { clipInTab } from "../model/session/clip-in-tab";
import {
  editorField,
  editorText,
  eventually,
  setupClipEditorTests,
  setupUser,
  openPanelRows,
} from "../test/clip-editor-tabs";
import { handOverKey, inAnotherTab } from "../test/fake-crypto";
import { CLIP_PASSPHRASE, clipFixture, encryptedClip, world } from "../test/fake-world";
import { advance } from "../test/timers";
import { flushPending, pastResend } from "../test/waits";
import { withinTab } from "../test/within-tab";

setupClipEditorTests();

const BURNED = MESSAGES.en.clip.editor.burned;
const GONE_OR_DELETED = MESSAGES.en.clip.ended.goneOrDeleted;

/** A page of this tab on the clip, as after a language switch, and what a person sees on it. */
function openPage() {
  const { container } = render(<ClipEditor slug="my-clip" />);
  const page = withinTab(container);
  return {
    page,
    shown: () => editorText(editorField(container)),
    revealButton: () => page.queryByRole("button", { name: /reveal/i }),
    findReveal: () => page.findByRole("button", { name: /reveal/i }),
  };
}

/** The clip sealed to this reader: burn-after-read, made by someone else. */
function sealToReader() {
  world.clip = clipFixture({ burnAfterRead: true, isOwner: false, content: "for one reader" });
}

describe("ClipEditor revealing a clip on one of a tab's pages", () => {
  it("shows the text revealed on the tab's other page too, burning it once", async () => {
    sealToReader();
    const a = openPage();
    const b = openPage();
    await b.findReveal();
    fireEvent.click(await a.findReveal());

    await eventually(() => expect(b.shown()).toBe("for one reader"));
    expect(b.page.getByText(BURNED).textContent).toBe(BURNED);
    expect(b.revealButton()).toBeNull();
    expect(a.shown()).toBe("for one reader");
    expect(world.opens).toBe(1);
    expect(world.clip).toBeNull();
  });

  it("answers a reveal asked on the other page meanwhile with the one already sent", async () => {
    sealToReader();
    const a = openPage();
    const b = openPage();
    const revealB = await b.findReveal();
    fireEvent.click(await a.findReveal());
    fireEvent.click(revealB);

    await eventually(() => expect(b.shown()).toBe("for one reader"));
    await flushPending();
    expect(world.opens).toBe(1);
    expect(b.page.queryByText(new RegExp(GONE_OR_DELETED))).toBeNull();
    expect(a.page.queryByText(new RegExp(GONE_OR_DELETED))).toBeNull();
    expect(document.body.textContent).not.toMatch(/something went wrong/i);
  });

  it("sends the other page's reveal too when the first was answered without a burn", async () => {
    sealToReader();
    const a = openPage();
    const b = openPage();
    const revealB = await b.findReveal();
    const revealA = await a.findReveal();
    // Burn-after-read turned off since the pages showed it sealed: a reveal reads it, burning none.
    world.clip = { ...defined(world.clip ?? undefined), burnAfterRead: false };
    fireEvent.click(revealA);
    fireEvent.click(revealB);

    await eventually(() => expect(b.shown()).toBe("for one reader"));
    await eventually(() => expect(a.shown()).toBe("for one reader"));
    expect(world.opens).toBe(2);
    expect(world.clip?.content).toBe("for one reader");
    expect(a.page.queryByText(BURNED)).toBeNull();
    expect(b.page.queryByText(BURNED)).toBeNull();
  });

  it("shows the text revealed to a page of the tab opened after it burned", async () => {
    sealToReader();
    const a = openPage();
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(a.shown()).toBe("for one reader"));
    // Read past a modal sheet over the page, which would hide an alert in it.
    expect(announcedLines("assertive")).toEqual([BURNED]);

    const later = openPage();
    await eventually(() => expect(later.shown()).toBe("for one reader"));
    expect(later.page.getByText(BURNED).textContent).toBe(BURNED);
    expect(world.opens).toBe(1);
  });

  it("shows the text to a page that found the name empty before the reveal's answer", async () => {
    sealToReader();
    const a = openPage();
    world.loseNextAnswer = true;
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(world.clip).toBeNull());
    const later = openPage();
    await later.page.findByText(/not saved yet/i);
    await pastResend(0);

    await eventually(() => expect(later.shown()).toBe("for one reader"));
    expect(later.page.getByText(BURNED).textContent).toBe(BURNED);
    expect(a.shown()).toBe("for one reader");
  });

  it("keeps the words typed on a page of the free name, which the reveal's answer finds", async () => {
    sealToReader();
    const a = openPage();
    world.loseNextAnswer = true;
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(world.clip).toBeNull());
    const later = openPage();
    await later.page.findByText(/not saved yet/i);
    world.failSave = 500; // still on the free name when the response arrives
    await setupUser().type(editorField(later.page.getByRole("main")), "mine");
    await pastResend(0);

    await eventually(() => expect(a.shown()).toBe("for one reader"));
    await flushPending();
    expect(later.shown()).toBe("mine");
    expect(later.page.queryByText(BURNED)).toBeNull();
    expect(world.clip).toBeNull();
  });

  it("keeps the passphrase chosen on a page of the free name, which the answer finds", async () => {
    sealToReader();
    const a = openPage();
    world.loseNextAnswer = true;
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(world.clip).toBeNull());
    const later = openPage();
    await later.page.findByText(/not saved yet/i);
    const user = setupUser();
    await openPanelRows("Encryption");
    await user.type(later.page.getByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);
    await later.page.findByRole("button", { name: "Remove encryption" });
    await pastResend(0);

    await eventually(() => expect(a.shown()).toBe("for one reader"));
    await flushPending();
    expect(later.shown()).toBe("");
    expect(later.page.queryByText(BURNED)).toBeNull();
    expect(later.page.getByRole("button", { name: "Remove encryption" }).textContent).toBe(
      "Remove encryption",
    );
  });

  it("leaves a page sealed on the clip made again under the name since the burn", async () => {
    sealToReader();
    const a = openPage();
    world.loseNextAnswer = true;
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(world.clip).toBeNull());
    world.clip = clipFixture({
      burnAfterRead: true,
      isOwner: false,
      content: "the next reader's",
      createdAt: "2026-02-01T00:00:00.000Z",
    });
    const b = openPage();
    await b.findReveal();
    await pastResend(0);

    await eventually(() => expect(a.shown()).toBe("for one reader"));
    await flushPending();
    expect(b.revealButton()).not.toBeNull();
    expect(b.page.queryByText(/for one reader/)).toBeNull();
  });

  it("shows the other page an encrypted clip opened with the key the tab held", async () => {
    handOverKey();
    world.clip = { ...encryptedClip(), burnAfterRead: true, isOwner: false };
    const a = openPage();
    const b = openPage();
    await b.findReveal();
    fireEvent.click(await a.findReveal());

    await eventually(() => expect(b.shown()).toBe("hello"));
    expect(b.page.queryByLabelText("Passphrase")).toBeNull();
    expect(a.shown()).toBe("hello");
  });

  it("shows the other page the clip burned though the page that revealed it couldn't", async () => {
    sealToReader();
    const a = openPage();
    const b = openPage();
    await b.findReveal();
    vi.spyOn(ClipDisplay.prototype, "apply").mockRejectedValueOnce(new Error("unexpected"));
    fireEvent.click(await a.findReveal());

    await eventually(() => expect(b.shown()).toBe("for one reader"));
    expect(world.opens).toBe(1);
  });

  it("forgets the text revealed once its files can't be fetched, for a page opened then", async () => {
    sealToReader();
    const a = openPage();
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(a.shown()).toBe("for one reader"));
    // When it burned: `ClipInTab`'s own test pins the step before the limit.
    const { burnedAt } = defined(clipInTab("my-clip").forgetRevealedIfStale() ?? undefined);
    await advance(burnedAt + BURN_FILE_GRACE_MINUTES * 60_000 - serverNow());

    const later = openPage();
    await later.page.findByText(/not saved yet/i);
    expect(later.shown()).toBe("");
    expect(later.page.queryByText(BURNED)).toBeNull();
  });

  it("shows the clip made under the name since, not the text revealed, to a later page", async () => {
    sealToReader();
    const a = openPage();
    fireEvent.click(await a.findReveal());
    await eventually(() => expect(a.shown()).toBe("for one reader"));
    world.clip = clipFixture({ content: "made since", createdAt: "2026-02-01T00:00:00.000Z" });

    const later = openPage();
    await eventually(() => expect(later.shown()).toBe("made since"));
    expect(later.page.queryByText(BURNED)).toBeNull();
  });

  it("shows an encrypted clip revealed on one page on the other, under its key", async () => {
    world.clip = { ...encryptedClip(), burnAfterRead: true, isOwner: false };
    const a = openPage();
    const b = openPage();
    await b.page.findByLabelText("Passphrase");
    const user = setupUser();
    await user.type(await a.page.findByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);
    // Its locked form tells no burn: unlocked, the page learns it, and asks before revealing.
    await user.click(await a.findReveal());

    await eventually(() => expect(b.shown()).toBe("hello"));
    expect(a.shown()).toBe("hello");
    expect(b.page.queryByLabelText("Passphrase")).toBeNull();
    expect(world.opens).toBe(1);
    expect(world.clip).toBeNull();
  });
});

describe("ClipEditor sealed while another device reveals the clip", () => {
  it("says it is gone when its own reveal finds it gone, offering no reveal", async () => {
    sealToReader();
    const b = inAnotherTab(openPage);
    const reveal = await b.findReveal();
    world.clip = null; // revealed elsewhere, not yet heard of
    fireEvent.click(reveal);

    await b.page.findByText(GONE_OR_DELETED);
    expect(b.revealButton()).toBeNull();
  });
});
