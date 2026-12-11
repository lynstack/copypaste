import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it, vi } from "vitest";
import { ApiError, siteLimits } from "#/shared/api";
import { say, type Message } from "#/shared/i18n";
import { NoClipTaken, TextTooLarge } from "./save-errors";
import { handleSaveFailure } from "./save-failure";
import type { ClipSession } from "../session/clip-session";

/** A session whose editor is open or closed, recording the reason of each rescue it offers. */
function session(closed: boolean) {
  const rescued: Message[] = [];
  const double = {
    state: {},
    loader: {},
    autosave: { isClosed: () => closed },
    words: { rescueUnsaved: vi.fn((reason: Message) => void rescued.push(reason)) },
  };
  return { session: double as unknown as ClipSession, rescued };
}

const refusedTooLarge = () => new ApiError(413, "refused", { code: "tooLarge" });

describe("handleSaveFailure on text too large", () => {
  it.each([
    ["the tab's own check", () => new TextTooLarge(1024)],
    ["the server's refusal", refusedTooLarge],
  ])("holds the words from %s while the editor is open, offering none", (_, err) => {
    const { session: open, rescued } = session(false);
    expect(handleSaveFailure(open, err())).toBe("hold");
    expect(rescued).toEqual([]);
  });

  it("offers them once closed, over the limit the tab checked", () => {
    const { session: closed, rescued } = session(true);
    expect(handleSaveFailure(closed, new TextTooLarge(1024))).toBe("stop");
    expect(rescued.map((reason) => say(reason, "en"))).toEqual([
      "Your text is over 1 KB, so your last changes weren't saved.",
    ]);
  });

  it("offers words the server refused over the limit the tab learned since", async () => {
    await siteLimits.load();
    const { session: closed, rescued } = session(true);
    expect(handleSaveFailure(closed, refusedTooLarge())).toBe("stop");
    expect(rescued.map((reason) => say(reason, "en"))).toEqual([
      `Your text is over ${TEST_SITE_LIMITS.maxTextBytes / 1024} KB, so your last changes weren't saved.`,
    ]);
  });

  it("offers words the server refused as refused while the tab knows no limit", () => {
    const { session: closed, rescued } = session(true);
    expect(handleSaveFailure(closed, refusedTooLarge())).toBe("stop");
    expect(rescued.map((reason) => say(reason, "en"))).toEqual([
      "The text is longer than this site allows. Shorten it. Your last changes weren't saved.",
    ]);
  });
});

describe("handleSaveFailure on a site with no room for now", () => {
  const NO_ROOM = ["siteFull", "addressBudgetSpent"] as const;

  it.each(NO_ROOM)("says why and holds the text while the editor is open: %s", (code) => {
    const notices: Message[] = [];
    const { session: open, rescued } = session(false);
    Object.assign(open.state, { notify: (notice: Message) => void notices.push(notice) });
    expect(handleSaveFailure(open, new ApiError(409, "refused", { code }))).toBe("hold");
    expect(notices.map((notice) => say(notice, "en"))).toEqual([
      say((m) => m.api.refusals[code], "en"),
    ]);
    expect(rescued).toEqual([]);
  });

  it.each(NO_ROOM)("offers the text once the editor closed: %s", (code) => {
    const { session: closed, rescued } = session(true);
    expect(handleSaveFailure(closed, new ApiError(409, "refused", { code }))).toBe("stop");
    expect(rescued.map((reason) => say(reason, "en"))).toEqual([
      `${say((m) => m.api.refusals[code], "en")} Your last changes weren't saved.`,
    ]);
  });
});

describe("handleSaveFailure on a conflict", () => {
  /** An open editor on a clip that exists, recording its loads and notices. */
  function onClip() {
    const notices: Message[] = [];
    const reload = vi.fn(() => Promise.resolve());
    const double = {
      state: { clip: {}, showsClip: true, notify: (notice: Message) => void notices.push(notice) },
      loader: { reload },
      autosave: { isClosed: () => false },
      words: { rescueUnsaved: vi.fn() },
    };
    return { session: double as unknown as ClipSession, reload, notices };
  }

  it.each([
    ["the clip moved on", new ApiError(409, "refused", { code: "stale" })],
    ["a refusal the database named no code for", new ApiError(409, "refused")],
    ["a change the doc took no clip for", new NoClipTaken()],
  ])("loads the clip and tries again on %s", (_, err) => {
    const { session: open, reload, notices } = onClip();
    expect(handleSaveFailure(open, err)).toBe("retry");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(notices).toEqual([]);
  });

  it.each([
    [
      "a conflict a load mends nothing of",
      new ApiError(409, "refused", { code: "lifetimeNotOffered" }),
    ],
    ["a code this page doesn't know", new ApiError(409, "refused", { codeGiven: true })],
  ])("stops and says so, loading nothing, on %s", (_, err) => {
    const { session: open, reload, notices } = onClip();
    expect(handleSaveFailure(open, err)).toBe("stop");
    expect(reload).toHaveBeenCalledTimes(0);
    expect(notices).toHaveLength(1);
  });
});
