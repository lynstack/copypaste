import { LINK_SLOT, PASSPHRASE_SLOT } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { ClipFile, ClipPayload } from "#/shared/api";
import { tabKeys } from "#/shared/crypto";
import { say, verbatim } from "#/shared/i18n";
import { clipInTab } from "./clip-in-tab";
import { ClipState } from "./clip-state";
import { sealedPhase } from "./sealed-phase";
import { heldOf, sealedClipFixture } from "../../test/fake-world";

const CREATED = "2026-01-01T00:00:00.000Z";
const LATER = "2026-02-01T00:00:00.000Z";

function clipFixture(overrides: Partial<ClipPayload> = {}): ClipPayload {
  return {
    slug: "my-clip",
    content: "hello",
    state: null,
    encrypted: false,
    keyId: null,
    pendingEntries: 0,
    keySlots: [],
    burnAfterRead: false,
    updates: [],
    version: 1,
    burnVersion: 0,
    expiryVersion: 0,
    keptDays: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2026-01-01T01:00:00.000Z",
    isOwner: true,
    files: [],
    channel: "0123456789abcdef",
    links: [],
    ...overrides,
  };
}

describe("ClipState", () => {
  it("shows the text to type in only for a clip loaded, or one not created yet", () => {
    const state = new ClipState("my-clip");
    const shown = (phase: Parameters<ClipState["setPhase"]>[0]) => {
      state.setPhase(phase);
      return state.textShown;
    };
    expect(shown({ kind: "ready" })).toBe(true);
    expect(shown({ kind: "new" })).toBe(true);
    expect(shown({ kind: "loading" })).toBe(false);
    expect(
      shown({
        kind: "locked",
        interrupted: true,
        on: { keyId: "k", slots: [], createdAt: "c", version: 1 },
      }),
    ).toBe(false);
    expect(shown(sealedPhase(sealedClipFixture()))).toBe(false);
    expect(shown({ kind: "gone", reason: verbatim("gone") })).toBe(false);
    expect(shown({ kind: "error", message: verbatim("error") })).toBe(false);
  });

  it("keeps one snapshot until something changes, then tells subscribers", () => {
    const state = new ClipState("my-clip");
    const listener = vi.fn();
    state.subscribe(listener);
    const first = state.getSnapshot();
    expect(state.getSnapshot()).toBe(first);

    state.setPhase({ kind: "ready" });
    expect(listener).toHaveBeenCalledOnce();
    expect(state.getSnapshot()).not.toBe(first);
    expect(state.getSnapshot().phase).toEqual({ kind: "ready" });
  });

  it("renders the text on screen, and tells subscribers when it changes", () => {
    const state = new ClipState("my-clip");
    const listener = vi.fn();
    state.subscribe(listener);
    state.doc.edit("typed");
    expect(state.getSnapshot().text).toBe("typed");
    expect(listener).toHaveBeenCalledOnce();
  });

  it("stops telling a subscriber that unsubscribed", () => {
    const state = new ClipState("my-clip");
    const listener = vi.fn();
    state.subscribe(listener)();
    state.setPhase({ kind: "new" });
    expect(listener).not.toHaveBeenCalled();
  });

  it("can edit while open, and is read-only once revealed here or ended", () => {
    const state = new ClipState("my-clip");
    expect(state.getSnapshot().editing).toBe(false); // still loading
    state.setPhase({ kind: "new" });
    expect(state.getSnapshot()).toMatchObject({ editing: true, readOnly: false });

    state.setBurnedAt(1);
    expect(state.getSnapshot()).toMatchObject({ editing: false, readOnly: true, burned: true });

    const ended = new ClipState("my-clip");
    ended.setPhase({ kind: "ready" });
    ended.setEnded(verbatim("This clip was deleted."));
    expect(ended.readOnly).toBe(true);
    expect(ended.getSnapshot().editing).toBe(false);
  });

  it("keeps the text and state it sent when a save answers without them", () => {
    const state = new ClipState("my-clip");
    const {
      content: _content,
      state: _state,
      updates: _updates,
      ...meta
    } = clipFixture({ version: 2 });
    state.applySaved({ created: false, clip: meta }, { content: "enc:sent", state: "c3Q=" });
    expect(state.clip).toMatchObject({ content: "enc:sent", state: "c3Q=", version: 2 });
  });

  it("opens the stored text at its own version once an answer without text moved the clip on", () => {
    const state = new ClipState("my-clip");
    state.takeWholeClip(clipFixture({ version: 3, content: "loaded" }));
    const {
      content: _content,
      state: _state,
      updates: _updates,
      ...meta
    } = clipFixture({ version: 5, expiresAt: null });
    // A setting's response two versions on: another device's append came in between.
    state.applyWithoutText({ created: false, clip: meta });

    expect(state.clip).toMatchObject({ version: 5, expiresAt: null });
    expect(state.storedClip()).toMatchObject({ version: 3, content: "loaded", expiresAt: null });
  });

  it("opens the stored text under its own key once an answer without text brought another", () => {
    const state = new ClipState("my-clip");
    const older = { encrypted: true, keyId: "olderkeyidolderk", keySlots: [PASSPHRASE_SLOT] };
    state.takeWholeClip(clipFixture({ version: 3, content: "enc:older", ...older }));
    const newer = { encrypted: true, keyId: "newerkeyidnewerk", keySlots: [LINK_SLOT] };
    const {
      content: _content,
      state: _state,
      updates: _updates,
      ...meta
    } = clipFixture({ version: 5, ...newer });
    // An expiry's response after a second key change, before the fetch that brings its text.
    state.applyWithoutText({ created: false, clip: meta });

    expect(state.clip).toMatchObject({ version: 5, keyId: "newerkeyidnewerk" });
    expect(state.storedClip()).toMatchObject({ version: 3, content: "enc:older", ...older });
  });

  it("tells a clip older than the one shown: an earlier version, or one deleted since", () => {
    const state = new ClipState("my-clip");
    expect(state.isOlderThanShown(clipFixture())).toBe(false);
    state.takeWholeClip(clipFixture({ version: 3, createdAt: "2026-02-01T00:00:00.000Z" }));
    expect(state.isOlderThanShown({ version: 2, createdAt: "2026-02-01T00:00:00.000Z" })).toBe(
      true,
    );
    expect(state.isOlderThanShown({ version: 3, createdAt: "2026-02-01T00:00:00.000Z" })).toBe(
      false,
    );
    expect(state.isOlderThanShown({ version: 9, createdAt: "2026-01-01T00:00:00.000Z" })).toBe(
      true,
    );
    expect(state.isOlderThanShown({ version: 1, createdAt: "2026-03-01T00:00:00.000Z" })).toBe(
      false,
    );
    // Made within the same millisecond: neither is older, so neither is ignored.
    expect(state.isOlderThanShown({ version: 1, createdAt: "2026-02-01T00:00:00.000400Z" })).toBe(
      false,
    );
  });

  it("ignores a save's answer about a clip older than the one shown", () => {
    const state = new ClipState("my-clip");
    state.takeWholeClip(clipFixture({ version: 3, createdAt: "2026-02-01T00:00:00.000Z" }));
    const {
      content: _content,
      state: _state,
      updates: _updates,
      ...old
    } = clipFixture({ version: 5 });
    expect(state.applySaved({ created: false, clip: old }, { content: "x", state: null })).toBe(
      false,
    );
    expect(state.clip?.createdAt).toBe("2026-02-01T00:00:00.000Z");
  });

  it("applies no answer without text about a clip older than the one shown, and says so", () => {
    const state = new ClipState("my-clip");
    state.takeWholeClip(clipFixture({ version: 3, createdAt: "2026-02-01T00:00:00.000Z" }));
    const { content: _c, state: _s, updates: _u, ...old } = clipFixture({ version: 5 });
    expect(state.applyWithoutText({ created: false, clip: old })).toBe(false);
    expect(state.clip).toMatchObject({ version: 3, createdAt: "2026-02-01T00:00:00.000Z" });
  });

  it("takes the clip a save created whole, and says it applied", () => {
    const state = new ClipState("my-clip");
    const created = clipFixture({ content: "enc:sent", version: 1 });
    const res = { created: true as const, clip: created, ownerToken: "owner" };
    expect(state.applySaved(res, { content: "enc:sent", state: null })).toBe(true);
    expect(state.storedClip()).toMatchObject({ content: "enc:sent", version: 1 });
  });

  it("stores no text when an answer without text comes before any clip is shown", () => {
    const state = new ClipState("my-clip");
    const { content: _c, state: _s, updates: _u, ...meta } = clipFixture({ version: 2 });
    state.applyWithoutText({ created: false, clip: meta });
    expect(state.storedClip()).toMatchObject({ content: "", state: null, updates: [], version: 0 });
  });

  // Moving the text past a version written elsewhere would let a GET respond 304 without it.
  it.each([
    ["the clip's next version", { version: 4, createdAt: CREATED }, 4],
    ["a version past one written in between", { version: 5, createdAt: CREATED }, 3],
    ["the next version of another clip under the name", { version: 4, createdAt: LATER }, 3],
  ])("moves the text and clip past a change of the tab's only to %s", (_, at, expected) => {
    const state = new ClipState("my-clip");
    state.takeWholeClip(clipFixture({ version: 3 }));
    const server = { text: "hello", state: null, updates: [], stored: "hello" };
    state.doc.take(state.doc.read({ ...server, version: 3, createdAt: CREATED }));
    state.advanceIfNextVersion(at);
    expect(state.doc.version).toBe(expected);
    expect(state.clip?.version).toBe(expected);
  });

  it("patches the clip without touching the files uploads add to", () => {
    const state = new ClipState("my-clip");
    const file: ClipFile = {
      id: "f",
      name: "a.txt",
      mime: "text/plain",
      size: 1,
      createdAt: "",
      expiresAt: "",
      wrappedKey: null,
    };
    state.takeWholeClip(clipFixture());
    state.updateFiles((files) => [...files, file]);
    state.patchClip({ burnAfterRead: true });
    expect(state.clip?.burnAfterRead).toBe(true);
    expect(state.files).toHaveLength(1);
  });

  it("does nothing to a clip that isn't loaded", () => {
    const state = new ClipState("my-clip");
    state.patchClip({ burnAfterRead: true });
    expect(state.clip).toBeNull();
  });

  it("holds each toast until the page shows it, and joins words offered more than once", () => {
    const state = new ClipState("my-clip");
    state.notify(verbatim("First"));
    state.notify(verbatim("Second"), "info");
    const first = defined(state.getSnapshot().notices[0]);
    state.noticeShown(first.id);
    const notices = state.getSnapshot().notices.map((n) => [say(n.text, "en"), n.tone]);
    expect(notices).toEqual([["Second", "info"]]);

    const reason = verbatim("r");
    const a = { words: "a", storedAs: "plain" as const };
    const b = { words: "b", storedAs: null };
    state.setRescued({ reason, pieces: [a] });
    state.setRescued((shown) => (shown ? { ...shown, pieces: [...shown.pieces, b] } : null));
    expect(state.rescued).toEqual({ reason, pieces: [a, b] });
  });

  it("lets words reach storage only while the clip is plain and no key is set", async () => {
    const state = new ClipState("my-clip");
    expect(state.encryption.wordsStorable).toBe(true);
    state.takeWholeClip(clipFixture({ encrypted: true, keyId: "ssssssssssssssss" }));
    expect(state.encryption.wordsStorable).toBe(false);
    state.takeWholeClip(clipFixture());
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
    ]);
    state.setKey(heldOf(key, "s"));
    expect(state.encryption.wordsStorable).toBe(false);
  });

  it("keeps words only sealed under a key the tab encrypted the clip under, until past it", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
    ]);
    // A name of its own: what the tab shares about a clip outlives the test, until it forgets
    // the key.
    const slug = "encrypted-in-this-tab";
    const createdAt = clipFixture().createdAt;
    const held = heldOf(key, "s", [PASSPHRASE_SLOT]);
    clipInTab(slug).encryptedHere(key, { held, createdAt, version: 2 });
    onTestFinished(() => tabKeys().forget(slug, "s"));
    const state = new ClipState(slug);
    const keptUnderTabKey = () => [
      state.encryption.typedInPlain,
      state.encryption.plainWordsStorable,
      state.encryption.draftKey,
    ];
    // Named by its id and a copy of its slots.
    const lock = { keyId: "s", slots: [PASSPHRASE_SLOT] };
    const sealed = [false, false, { key, lock }];
    // Not loaded yet, the clip as it was then, or an older one made under the name.
    expect(keptUnderTabKey()).toEqual(sealed);
    state.takeWholeClip(clipFixture({ version: 2 }));
    expect(keptUnderTabKey()).toEqual(sealed);
    state.takeWholeClip(clipFixture({ createdAt: "2025-12-01T00:00:00.000Z" }));
    expect(keptUnderTabKey()).toEqual(sealed);
    // Changed since, or made again under the name since.
    state.takeWholeClip(clipFixture({ version: 3 }));
    expect(keptUnderTabKey()).toEqual([true, true, null]);
    state.takeWholeClip(clipFixture({ createdAt: "2026-02-01T00:00:00.000Z" }));
    expect(keptUnderTabKey()).toEqual([true, true, null]);
    // Taken: kept under the session's own key.
    state.takeWholeClip(clipFixture({ version: 2, encrypted: true, keyId: "s" }));
    state.setKey(held);
    expect(state.encryption.draftKey).toEqual({ key, lock });
    expect(state.encryption.plainWordsStorable).toBe(true);
  });

  it("counts words given up while encryption is turned on as typed in plain, kept nowhere yet", async () => {
    const state = new ClipState("my-clip");
    let during: [boolean, boolean] | null = null;
    await state.encryption.whileEncrypting(async () => {
      during = [state.encryption.typedInPlain, state.encryption.wordsStorable];
    });
    expect(during).toEqual([true, false]);
  });

  it("hands the tab the key its own encryption lands under", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
    ]);
    const slug = "encrypted-here";
    onTestFinished(() => tabKeys().forget(slug, "s"));
    const landed = vi.fn();
    clipInTab(slug).join({ encryptedHere: landed, changed: () => {} });
    const state = new ClipState(slug);
    await state.encryption.whileEncrypting(async () => {});
    expect(landed).not.toHaveBeenCalled();
    await state.encryption.whileEncrypting(async () => state.setKey(heldOf(key, "s")));
    expect(landed).toHaveBeenCalledTimes(1);
    expect(tabKeys().held(slug)?.key).toBe(key);
  });
});
