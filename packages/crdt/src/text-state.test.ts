import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  applyStored,
  eitherDeletesOthersWords,
  docFromState,
  docOfStored,
  encodeChangesSince,
  encodeState,
  updateFromStored,
  hasOwnChangesBeyond,
  holdsAll,
  holdsDeletes,
  holdsSnapshot,
  type DeleteSet,
  removeUnstorable,
  replaceText,
  rootOf,
  seedClientId,
  seedDoc,
  textOf,
  vectorOf,
} from "./text-state.ts";

/** Brings each doc up to date with the other. */
function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(b));
  Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a));
}

describe("seedDoc", () => {
  it("makes the same bytes on every device seeding from the same stored content", async () => {
    const a = seedDoc("Xin chào 👋\nline two", "stored-a");
    const b = seedDoc("Xin chào 👋\nline two", "stored-a");
    expect(encodeState(a)).toEqual(encodeState(b));
    expect(a.clientID).not.toBe(b.clientID);
  });

  it("lets two devices' concurrent edits on the same seed merge, keeping both", async () => {
    const a = seedDoc("hello", "hello");
    const b = seedDoc("hello", "hello");
    textOf(a).insert(5, " from A");
    textOf(b).insert(0, "B says ");
    sync(a, b);
    expect(textOf(a).toString()).toBe("B says hello from A");
    expect(textOf(b).toString()).toBe("B says hello from A");
  });

  it("writes as a different client for different stored content of the same text", async () => {
    expect(seedClientId("ciphertext-1")).not.toBe(seedClientId("ciphertext-2"));
    const a = seedDoc("same", "ciphertext-1");
    const b = seedDoc("same", "ciphertext-2");
    expect(encodeState(a)).not.toEqual(encodeState(b));
  });

  it("names the seed's client by a 32-bit id derived from the stored content alone", async () => {
    const id = seedClientId("stored");
    expect(id).toBe(seedClientId("stored"));
    expect(Number.isInteger(id) && id >= 0 && id < 2 ** 32).toBe(true);
  });

  it("seeds an empty text with its root alone, the same on every device", async () => {
    const a = seedDoc("", "");
    const b = seedDoc("", "");
    expect(encodeState(a)).toEqual(encodeState(b));
    expect(textOf(a).toString()).toBe("");
    expect(rootOf(a)).toBe(seedClientId(""));
  });
});

describe("docFromState", () => {
  it("gives back the doc an encoded state holds, history included", async () => {
    const doc = seedDoc("first draft", "first draft");
    textOf(doc).delete(0, 6);
    textOf(doc).insert(textOf(doc).length, " ✓");
    const restored = docFromState(encodeState(doc), "draft ✓");
    expect(restored && textOf(restored).toString()).toBe("draft ✓");

    // The restored doc keeps merging with the one it came from.
    if (!restored) throw new Error("expected a doc");
    textOf(doc).insert(0, "A: ");
    textOf(restored).insert(textOf(restored).length, " B");
    sync(doc, restored);
    expect(textOf(doc).toString()).toBe("A: draft ✓ B");
  });

  it("refuses a state whose text isn't the clip's", async () => {
    const doc = seedDoc("old words", "old words");
    expect(docFromState(encodeState(doc), "new words")).toBeNull();
  });

  it("refuses an unknown format, an empty state and bytes that don't decode", async () => {
    const state = encodeState(seedDoc("text", "text"));
    const otherFormat = Uint8Array.from(state);
    otherFormat[0] = 2;
    expect(docFromState(otherFormat, "text")).toBeNull();
    expect(docFromState(new Uint8Array(), "")).toBeNull();
    const garbage = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) % 256);
    garbage[0] = state[0] ?? 0;
    expect(docFromState(garbage, "text")).toBeNull();
  });

  it("holds no deleted words, though an undo history keeps them in the doc", () => {
    const doc = seedDoc("", "");
    const text = textOf(doc);
    const undo = new Y.UndoManager(text, { trackedOrigins: new Set(["typed"]) });
    doc.transact(() => text.insert(0, "hello MYPASSWORD123"), "typed");
    undo.stopCapturing();
    doc.transact(() => text.delete(6, 13), "typed");

    const state = encodeState(doc);
    expect(new TextDecoder().decode(state)).not.toContain("MYPASSWORD123");
    const restored = docFromState(state, "hello ");
    if (!restored) throw new Error("expected a doc");
    expect(holdsSnapshot(restored, Y.snapshot(doc))).toBe(true);

    undo.undo();
    expect(text.toString()).toBe("hello MYPASSWORD123");
  });

  it("keeps changes waiting on history the state lacks, out of its text until it arrives", () => {
    const doc = seedDoc("base", "base");
    const before = Y.encodeStateVector(doc);
    textOf(doc).insert(4, " 1");
    const first = Y.encodeStateAsUpdateV2(doc, before);
    const middle = Y.encodeStateVector(doc);
    textOf(doc).insert(6, "2");
    const second = Y.encodeStateAsUpdateV2(doc, middle);

    const saver = seedDoc("base", "base");
    Y.applyUpdateV2(saver, second); // the first never reached this device
    const restored = docFromState(encodeState(saver), "base");
    if (!restored) throw new Error("expected a doc");
    Y.applyUpdateV2(restored, first);
    expect(textOf(restored).toString()).toBe("base 12");
  });
});

describe("encodeState", () => {
  /** The state as a copy of the doc with garbage collection on encodes it: what it must equal. */
  function encodeCopy(doc: Y.Doc): Uint8Array {
    const copy = new Y.Doc({ gc: true });
    Y.applyUpdateV2(copy, Y.encodeStateAsUpdateV2(doc));
    const update = Y.encodeStateAsUpdateV2(copy);
    copy.destroy();
    return Uint8Array.of(1, ...update);
  }

  /** A device's doc grown from `stored`, with an undo history of its edits as the editor keeps. */
  function editedDoc(text: string, stored: string) {
    const doc = seedDoc(text, stored);
    const undo = new Y.UndoManager(textOf(doc), {
      trackedOrigins: new Set(["typed"]),
      captureTimeout: 0,
    });
    const type = (edit: (text: Y.Text) => void) => doc.transact(() => edit(textOf(doc)), "typed");
    return { doc, undo, type };
  }

  const holds = (state: Uint8Array, word: string) => new TextDecoder().decode(state).includes(word);

  /** Deterministic edits, inserting each `SECRET<n>` once and deleting some whole. */
  function fuzz(type: (edit: (text: Y.Text) => void) => void, doc: Y.Doc, edits: number) {
    let seed = 7;
    const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const live: string[] = [];
    const deleted: string[] = [];
    for (let i = 0; i < edits; i++) {
      const text = textOf(doc).toString();
      const victim =
        live.length > 0 && random() < 0.4 ? live.splice(random() * live.length, 1)[0] : undefined;
      if (victim !== undefined) {
        type((t) => t.delete(text.indexOf(victim), victim.length));
        deleted.push(victim);
      } else {
        const word = `SECRET${i}.`;
        const at = text.lastIndexOf(".", Math.floor(random() * text.length)) + 1;
        type((t) => t.insert(at, word));
        live.push(word);
      }
    }
    return deleted;
  }

  it("encodes what a garbage-collected copy of the doc does, leaving the doc as it was", () => {
    const { doc, undo, type } = editedDoc("base.", "base.");
    const deleted = fuzz(type, doc, 400);
    undo.undo();
    undo.undo();
    undo.redo();
    const before = Y.encodeStateAsUpdateV2(doc);

    const state = encodeState(doc);
    expect(state).toEqual(encodeCopy(doc));
    expect(Y.encodeStateAsUpdateV2(doc)).toEqual(before);
    expect(deleted.length).toBeGreaterThan(50);
    for (const word of deleted) {
      if (!textOf(doc).toString().includes(word)) expect(holds(state, word)).toBe(false);
    }
    while (undo.canUndo()) undo.undo();
    expect(textOf(doc).toString()).toBe("base.");
  });

  it("leaves out words another device deleted, which this device's undo history keeps", () => {
    const a = editedDoc("shared.", "shared.");
    const b = seedDoc("shared.", "shared.");
    a.type((t) => t.insert(7, " TYPED-THEN-GONE"));
    sync(a.doc, b);
    textOf(b).delete(7, 16);
    sync(a.doc, b);
    a.type((t) => t.delete(0, 1));

    const state = encodeState(a.doc);
    expect(state).toEqual(encodeCopy(a.doc));
    expect(holds(state, "TYPED-THEN-GONE")).toBe(false);
    expect(textOf(a.doc).toString()).toBe("hared.");
  });

  it("carries changes waiting on others the doc lacks, inserts and deletes, as a copy does", () => {
    const source = seedDoc("base", "base");
    const before = Y.encodeStateVector(source);
    textOf(source).insert(4, " 1");
    const first = Y.encodeStateAsUpdateV2(source, before);
    const middle = Y.encodeStateVector(source);
    textOf(source).insert(6, "2");
    textOf(source).delete(0, 1);
    const second = Y.encodeStateAsUpdateV2(source, middle);

    const { doc, type } = editedDoc("base", "base");
    type((t) => t.insert(0, "GONE "));
    type((t) => t.delete(0, 5));
    Y.applyUpdateV2(doc, second); // the first never reached this device
    expect(doc.store.pendingStructs).not.toBeNull();

    const state = encodeState(doc);
    expect(state).toEqual(encodeCopy(doc));
    expect(holds(state, "GONE")).toBe(false);
    const restored = docFromState(state, "ase");
    if (!restored) throw new Error("expected a doc");
    Y.applyUpdateV2(restored, first);
    expect(textOf(restored).toString()).toBe("ase 12");
  });

  it("carries deletes waiting on inserts the doc lacks, as a copy does", () => {
    const source = seedDoc("base", "base");
    const before = Y.encodeStateVector(source);
    textOf(source).insert(4, " more");
    const insert = Y.encodeStateAsUpdateV2(source, before);
    textOf(source).delete(4, 5);
    const deletes = Y.encodeStateAsUpdateV2(source, Y.encodeStateVector(source));

    const { doc } = editedDoc("base", "base");
    Y.applyUpdateV2(doc, deletes); // its insert never reached this device
    expect(doc.store.pendingDs).not.toBeNull();

    const state = encodeState(doc);
    expect(state).toEqual(encodeCopy(doc));
    const restored = docFromState(state, "base");
    if (!restored) throw new Error("expected a doc");
    Y.applyUpdateV2(restored, insert);
    expect(textOf(restored).toString()).toBe("base");
  });

  it("encodes a doc regrown from another seed, as compaction or an encryption change makes it", () => {
    const old = editedDoc("plain words.", "plain words.");
    fuzz(old.type, old.doc, 50);
    const regrown = editedDoc(textOf(old.doc).toString(), "ciphertext of the words");
    regrown.type((t) => t.insert(0, "REMOVED-AFTER-REGROWING "));
    regrown.type((t) => t.delete(0, 24));
    replaceText(regrown.doc, "new words.", "set");

    const state = encodeState(regrown.doc);
    expect(state).toEqual(encodeCopy(regrown.doc));
    expect(holds(state, "REMOVED-AFTER-REGROWING")).toBe(false);
    const restored = docFromState(state, "new words.");
    expect(restored && rootOf(restored)).toBe(seedClientId("ciphertext of the words"));
    expect(encodeState(seedDoc("x", "y"))[0]).toBe(1);
  });
});

describe("encodeChangesSince", () => {
  it("holds what the doc has beyond a vector, which merge into a copy that has the rest", () => {
    const doc = seedDoc("hello", "s");
    const server = seedDoc("hello", "s");
    const before = Y.encodeStateVector(doc);
    replaceText(doc, "hello, world", "typed");
    const stored = encodeChangesSince(doc, before);
    applyStored(server, [stored]);
    expect(textOf(server).toString()).toBe("hello, world");
    // Nothing the vector already counts: far smaller than the whole doc.
    expect(stored.length).toBeLessThan(encodeState(doc).length);
  });

  it("holds no words deleted since, though an undo history keeps them in the doc", () => {
    const doc = seedDoc("", "s");
    const undo = new Y.UndoManager(textOf(doc), {
      trackedOrigins: new Set(["typed"]),
      captureTimeout: 0,
    });
    const before = Y.encodeStateVector(doc);
    replaceText(doc, "secret", "typed");
    replaceText(doc, "", "typed");
    const stored = encodeChangesSince(doc, before);
    expect(new TextDecoder().decode(stored)).not.toContain("secret");
    undo.undo();
    expect(textOf(doc).toString()).toBe("secret");
  });
});

describe("encodeChangesSince, with changes waiting on others", () => {
  it("leaves out what waits on changes the doc lacks, which the server would count as held", () => {
    const author = seedDoc("hello", "s");
    const q0 = Y.encodeStateVector(author);
    replaceText(author, "hello Q", "typed");
    const p0 = Y.encodeStateVector(author);
    replaceText(author, "hello QP", "typed");
    const p = Y.encodeStateAsUpdateV2(author, p0);

    // This device got P without Q: P waits on it.
    const doc = seedDoc("hello", "s");
    Y.applyUpdateV2(doc, p);
    expect(textOf(doc).toString()).toBe("hello");
    const stored = encodeChangesSince(doc, Y.encodeStateVector(doc));
    const update = updateFromStored(stored);
    expect(update && Y.parseUpdateMetaV2(update).to.get(author.clientID)).toBeUndefined();
    // The doc keeps waiting on Q, P with it.
    Y.applyUpdateV2(doc, Y.encodeStateAsUpdateV2(author, q0));
    expect(textOf(doc).toString()).toBe("hello QP");
  });
});

describe("applyStored", () => {
  it("leaves out an update of an unknown format, or one that doesn't decode, merging the rest", () => {
    const doc = seedDoc("hello", "s");
    const other = seedDoc("hello", "s");
    const before = Y.encodeStateVector(other);
    replaceText(other, "hello!", "typed");
    const good = encodeChangesSince(other, before);
    const unknown = Uint8Array.from([9, ...good.subarray(1)]);
    const garbled = Uint8Array.from([good[0] ?? 0, 255, 255, 255]);
    applyStored(doc, [unknown, garbled, good]);
    expect(textOf(doc).toString()).toBe("hello!");
    expect(updateFromStored(unknown)).toBeNull();
  });
});

describe("rootOf", () => {
  it("names the seed a doc grew from, through its state", async () => {
    const seeded = seedDoc("text", "stored");
    expect(rootOf(seeded)).toBe(seedClientId("stored"));
    expect(rootOf(docFromState(encodeState(seeded), "text") ?? new Y.Doc())).toBe(rootOf(seeded));
    expect(rootOf(new Y.Doc())).toBeUndefined();
  });

  it("gives an unseeded doc the root of an empty seed it merges, keeping its words", async () => {
    const doc = new Y.Doc();
    textOf(doc).insert(0, "typed first");
    const empty = seedDoc("", "");
    Y.applyUpdateV2(doc, Y.encodeStateAsUpdateV2(empty));
    expect(rootOf(doc)).toBe(rootOf(empty));
    expect(textOf(doc).toString()).toBe("typed first");
  });
});

describe("replaceText", () => {
  it("applies the one change between the texts, by the origin given", async () => {
    const doc = seedDoc("hello world", "s");
    const origins: unknown[] = [];
    doc.on("afterTransaction", (t: Y.Transaction) => origins.push(t.origin));
    replaceText(doc, "hello brave world", "local");
    replaceText(doc, "hello brave world", "local");
    replaceText(doc, "hello", "local");
    expect(textOf(doc).toString()).toBe("hello");
    expect(origins).toEqual(["local", "local"]);
  });

  it("merges with an edit elsewhere in the text made meanwhile", async () => {
    const a = seedDoc("one two three", "s");
    const b = seedDoc("one two three", "s");
    replaceText(a, "ONE two three", "local");
    replaceText(b, "one two THREE", "local");
    sync(a, b);
    expect(textOf(a).toString()).toBe("ONE two THREE");
  });
});

describe("removeUnstorable", () => {
  it.each([
    ["nothing in text a clip can store", "plain 😀", "plain 😀", 0],
    ["each NUL and half a surrogate pair", "\u0000a\udc00b😀\u0000", "ab😀", 3],
  ])("removes %s, in one change by the origin given", (_case, before, after, count) => {
    // Typed here: a doc read from an update holds no half pair, which Yjs's encoding replaces;
    // a low half, as a high one's split takes the character after it for its pair.
    const doc = seedDoc("", "s");
    textOf(doc).insert(0, before);
    const origins: unknown[] = [];
    doc.on("afterTransaction", (t: Y.Transaction) => origins.push(t.origin));
    expect(removeUnstorable(doc, "local")).toBe(count);
    expect(textOf(doc).toString()).toBe(after);
    expect(origins).toEqual(count === 0 ? [] : ["local"]);
  });

  it("merges into a device's edits made meanwhile, which then hold it too", () => {
    const a = seedDoc("a\u0000b", "s");
    const b = seedDoc("a\u0000b", "s");
    removeUnstorable(a, "local");
    textOf(b).insert(3, "!");
    sync(a, b);
    expect(textOf(a).toString()).toBe("ab!");
    expect(textOf(b).toString()).toBe("ab!");
  });

  it("converges when two devices remove the same character at once", () => {
    const a = seedDoc("😀\u0000b\u0000", "s");
    const b = seedDoc("😀\u0000b\u0000", "s");
    removeUnstorable(a, "local");
    removeUnstorable(b, "local");
    sync(a, b);
    expect(textOf(a).toString()).toBe("😀b");
    expect(textOf(b).toString()).toBe("😀b");
  });
});

describe("state vectors", () => {
  it("tell whether a doc holds every change another counted", async () => {
    const a = seedDoc("x", "s");
    const b = seedDoc("x", "s");
    textOf(b).insert(1, "y");
    expect(holdsAll(a, vectorOf(b))).toBe(false);
    sync(a, b);
    expect(holdsAll(a, vectorOf(b))).toBe(true);
  });

  it("tell whether a doc has changes of its own beyond a vector", async () => {
    const a = seedDoc("x", "s");
    const b = seedDoc("x", "s");
    const saved = vectorOf(a);
    textOf(b).insert(1, "theirs");
    sync(a, b);
    expect(hasOwnChangesBeyond(a, saved)).toBe(false);
    textOf(a).insert(0, "mine");
    expect(hasOwnChangesBeyond(a, saved)).toBe(true);
    expect(hasOwnChangesBeyond(a, vectorOf(a))).toBe(false);
  });
});

describe("holdsDeletes", () => {
  const deletes = (ranges: [number, number][]): DeleteSet =>
    ({
      clients: new Map([[1, ranges.map(([clock, len]) => ({ clock, len }))]]),
    }) as unknown as DeleteSet;

  it("counts a range held as several ranges side by side, in any order", () => {
    expect(
      holdsDeletes(
        deletes([
          [3, 3],
          [0, 3],
        ]),
        deletes([[0, 6]]),
      ),
    ).toBe(true);
    expect(
      holdsDeletes(
        deletes([
          [0, 2],
          [3, 3],
        ]),
        deletes([[0, 6]]),
      ),
    ).toBe(false);
    expect(
      holdsDeletes(
        deletes([[0, 6]]),
        deletes([
          [1, 2],
          [4, 1],
        ]),
      ),
    ).toBe(true);
    expect(holdsDeletes(deletes([]), deletes([[0, 1]]))).toBe(false);
  });
});

describe("holdsSnapshot", () => {
  it("tells a doc that missed a delete from one that has it, though their vectors match", () => {
    const a = seedDoc("hello world", "s");
    const b = seedDoc("hello world", "s");
    textOf(b).delete(5, 6);
    const saved = Y.snapshot(b);
    expect(holdsAll(a, saved.sv)).toBe(true);
    expect(holdsSnapshot(a, saved)).toBe(false);
    sync(a, b);
    expect(holdsSnapshot(a, saved)).toBe(true);
    textOf(a).insert(0, "more ");
    expect(holdsSnapshot(a, saved)).toBe(true);
  });
});

describe("eitherDeletesOthersWords", () => {
  /** Two devices on the same seed, each about to append what it does next. */
  function twoDevices() {
    const a = seedDoc("hello", "hello");
    const b = new Y.Doc();
    Y.applyUpdateV2(b, Y.encodeStateAsUpdateV2(a));
    return { a, b, seen: Y.encodeStateVector(a) };
  }

  it("finds an update that deletes words the other inserts, either way round", () => {
    const { a, b, seen } = twoDevices();
    replaceText(a, "hello there", "set");
    const inserted = encodeChangesSince(a, seen);
    Y.applyUpdateV2(b, updateFromStored(inserted) ?? new Uint8Array());
    const before = Y.encodeStateVector(b);
    replaceText(b, "hello", "set");
    const deleting = encodeChangesSince(b, before);
    expect(eitherDeletesOthersWords(inserted, deleting)).toBe(true);
    expect(eitherDeletesOthersWords(deleting, inserted)).toBe(true);
  });

  it("finds none when one deletes only words the other doesn't insert", () => {
    const { a, b, seen } = twoDevices();
    replaceText(a, "hello there", "set");
    replaceText(b, "hell", "set");
    expect(eitherDeletesOthersWords(encodeChangesSince(a, seen), encodeChangesSince(b, seen))).toBe(
      false,
    );
  });

  it("finds none in an update of another format", () => {
    const { a, seen } = twoDevices();
    replaceText(a, "", "set");
    const deleting = encodeChangesSince(a, seen);
    expect(eitherDeletesOthersWords(deleting, Uint8Array.of(9, 1, 2))).toBe(false);
  });
});

describe("docOfStored", () => {
  const saved = (text: string) => {
    const doc = seedDoc("", "");
    replaceText(doc, text, null);
    return doc;
  };

  it("takes the stored state when it holds the text, with the updates saved since", () => {
    const doc = saved("hello");
    const state = encodeState(doc);
    const vector = Y.encodeStateVector(doc);
    textOf(doc).insert(5, " world");
    const update = encodeChangesSince(doc, vector);
    const read = docOfStored({ text: "hello", state, updates: [update], stored: "hello" });
    expect(textOf(read).toString()).toBe("hello world");
    expect(rootOf(read)).toBe(rootOf(doc));
  });

  it.each([
    ["no state", null],
    ["a state of other text", encodeState(saved("other"))],
  ])("seeds the text from what is stored when there is %s", (_, state) => {
    const read = docOfStored({ text: "hello", state, updates: [], stored: "c1" });
    const seeded = seedDoc("hello", "c1");
    expect(textOf(read).toString()).toBe("hello");
    expect(Y.encodeStateVector(read)).toEqual(Y.encodeStateVector(seeded));
  });
});
