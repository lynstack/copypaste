// @vitest-environment jsdom
import { LINK_SLOT, PASSPHRASE_SLOT } from "@copypaste/protocol/cases";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clipStorageKey } from "#/shared/lib";
import {
  FORMAT,
  itemFromJson,
  itemToJson,
  keepDrafts,
  takeDrafts,
  type Draft,
} from "./unsaved-draft";

const plain = (words: string): Draft => ({ lock: null, item: { words } });
const doc = {
  text: "typed",
  state: new Uint8Array([1, 2, 255]),
  createdAt: "2026-01-01",
  base: "typed over",
};
const sealed: Draft = {
  lock: { keyId: "keyidkeyidkeyid0", slots: [PASSPHRASE_SLOT] },
  sealed: "c2Vh",
};

const KEY = clipStorageKey("unsaved", "a");
const raw = () => JSON.parse(sessionStorage.getItem(KEY) ?? "null") as unknown;
/** Drafts an earlier load of the page kept, as a discarded tab leaves them. */
const keptEarlier = (drafts: object[]) =>
  sessionStorage.setItem(
    KEY,
    JSON.stringify({ v: FORMAT, kept: { earlier: { page: "an-earlier-load", drafts } } }),
  );

afterEach(() => {
  sessionStorage.clear();
});

describe("unsaved drafts", () => {
  it("hands the drafts an earlier load of the page kept over once", () => {
    keptEarlier([{ lock: null, item: { words: "words for a" } }, sealed]);
    expect(takeDrafts("a")).toEqual([plain("words for a"), sealed]);
    expect(takeDrafts("a")).toEqual([]);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("leaves this load's own drafts, which it still holds, for a later load", () => {
    keepDrafts("a", "mine", [plain("mine")]);
    expect(takeDrafts("a")).toEqual([]);
    expect(raw()).toMatchObject({
      v: FORMAT,
      kept: { mine: { drafts: [{ item: { words: "mine" } }] } },
    });
  });

  it("keeps each keeper's drafts apart, replacing and dropping only its own", () => {
    keepDrafts("a", "one", [plain("first")]);
    keepDrafts("a", "two", [sealed]);
    keepDrafts("a", "one", [plain("newer"), plain("more")]);
    expect(raw()).toMatchObject({
      kept: {
        one: { drafts: [{ item: { words: "newer" } }, { item: { words: "more" } }] },
        two: { drafts: [{ sealed: "c2Vh" }] },
      },
    });
    keepDrafts("a", "one", []);
    keepDrafts("a", "two", []);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("keeps a sealed draft as sealed, its words never in plain", () => {
    keepDrafts("a", "s", [sealed]);
    expect(raw()).toMatchObject({
      kept: { s: { drafts: [{ lock: sealed.lock, sealed: "c2Vh" }] } },
    });
    expect(JSON.stringify(raw())).not.toContain("item");
  });

  it("hands a kept doc over with its state and the clip it was typed on", () => {
    keepDrafts("a", "s", [{ lock: null, item: { doc } }]);
    const stored = raw() as { kept: { s: { drafts: object[] } } };
    keptEarlier(stored.kept.s.drafts);
    expect(takeDrafts("a")).toEqual([{ lock: null, item: { doc } }]);
  });

  it("seals an item as JSON, read back as it was", () => {
    expect(itemFromJson(itemToJson({ doc }))).toEqual({ doc });
    expect(itemFromJson(itemToJson({ words: "w" }))).toEqual({ words: "w" });
    expect(itemFromJson("not json")).toBeNull();
    expect(itemFromJson(JSON.stringify({ words: 1 }))).toBeNull();
  });

  it("keeps a doc's text as words when the doc doesn't fit", () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (value.includes('"state"')) throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    keepDrafts("a", "s", [plain("offered"), { lock: null, item: { doc } }]);
    expect(raw()).toMatchObject({
      kept: { s: { drafts: [{ item: { words: "offered" } }, { item: { words: "typed" } }] } },
    });
  });

  it("hands over a kept doc that names no clip, or no text it was typed over, as having none", () => {
    keptEarlier([{ lock: null, item: { doc: { text: "t", state: "AQ==" } } }]);
    const [draft] = takeDrafts("a");
    expect(draft).toMatchObject({ item: { doc: { createdAt: null, base: null } } });
  });

  it("ignores a kept doc it can't read, keeping the others", () => {
    keptEarlier([
      { lock: null, item: { words: "w" } },
      { lock: null, item: { doc: { text: "t", state: "%%%" } } },
    ]);
    expect(takeDrafts("a")).toEqual([plain("w")]);
  });

  it("ignores what it can't read, another format included", () => {
    sessionStorage.setItem(KEY, "not json");
    expect(takeDrafts("a")).toEqual([]);
    // As this format stores it, but named another.
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        v: FORMAT + 1,
        kept: { earlier: { page: "x", drafts: [{ lock: null, item: { words: "w" } }] } },
      }),
    );
    expect(takeDrafts("a")).toEqual([]);
    keptEarlier([{ lock: null, item: { words: 1 } }, { lock: { keyId: 1 } }]);
    expect(takeDrafts("a")).toEqual([]);
  });

  it("takes a draft sealed under a key opened by a link back, which names no secret", () => {
    const underLink = {
      lock: {
        keyId: "keyidkeyidkeyid0",
        slots: [{ ...LINK_SLOT, slotId: PASSPHRASE_SLOT.slotId }],
      },
      sealed: "c2Vh",
    };
    keptEarlier([underLink]);
    expect(takeDrafts("a")).toEqual([underLink]);
  });

  it.each([
    ["no slots", { keyId: "keyidkeyidkeyid0" }],
    ["a slot of a kind no key has", { keyId: "k", slots: [{ ...PASSPHRASE_SLOT, kind: "pin" }] }],
    // One no clip is derived with would only make the passphrase look wrong, or run long.
    [
      "a count no clip is derived with",
      { keyId: "k", slots: [{ ...PASSPHRASE_SLOT, kdfIterations: 1 }] },
    ],
    ["no key id", { slots: [PASSPHRASE_SLOT] }],
  ])("ignores a sealed draft whose key's lock names %s", (_case, lock) => {
    keptEarlier([{ ...sealed, lock }]);
    expect(takeDrafts("a")).toEqual([]);
  });

  it("drops the drafts when newer ones don't fit, so the older aren't offered for them", () => {
    keepDrafts("a", "s", [plain("older")]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    keepDrafts("a", "s", [plain("newer")]);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("goes on without storage that is full or unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(() => keepDrafts("a", "s", [plain("x")])).not.toThrow();
    expect(() => keepDrafts("a", "s", [])).not.toThrow();
    expect(takeDrafts("a")).toEqual([]);
  });
});
