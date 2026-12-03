import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  eitherDeletesOthersWords,
  encodeChangesSince,
  encodeState,
  replaceText,
  rootOf,
  seedDoc,
  textOf,
} from "#/shared/crdt";
import { mergeText } from "#/shared/lib";
import { ClipText } from "./clip-text";
import type { ServerText } from "./clip-text.types";

/** When the clip these tests load was created. */
const CREATED = "2026-01-01T00:00:00.000Z";

/** Version `version` of the clip created at `CREATED`, as a save's response names it. */
const at = (version: number) => ({ version, createdAt: CREATED });

/** The server's text, `text` saved over `base` by another device, as the API returns it. */
function server(text: string, version: number, base: Y.Doc | null = null): ServerText {
  if (!base) return { text, state: null, updates: [], stored: text, ...at(version) };
  replaceText(base, text, "elsewhere");
  return { text, state: encodeState(base), updates: [], stored: text, ...at(version) };
}

function loaded(text = "hello", version = 1) {
  const changes: string[] = [];
  const clip = new ClipText(() => changes.push(clip.text));
  clip.take(clip.read(server(text, version)));
  return { clip, changes };
}

describe("ClipText", () => {
  it("loads the server's text, with nothing of its own unsaved", () => {
    const { clip, changes } = loaded();
    expect(clip.text).toBe("hello");
    expect(clip.version).toBe(1);
    expect(clip.unsaved).toBe(false);
    expect(changes).toEqual(["hello"]);
  });

  it("counts typed words unsaved until a save holding them lands", () => {
    const { clip } = loaded();
    clip.edit("hello world");
    expect(clip.unsaved).toBe(true);
    const sent = clip.toSave();
    clip.edit("hello world!");
    clip.markSaved(sent, at(2));
    expect(clip.version).toBe(2);
    expect(clip.unsaved).toBe(true); // "!" came after the save
    clip.markSaved(clip.toSave(), at(3));
    expect(clip.unsaved).toBe(false);
  });

  it("builds a merge of entries apart from its text, which takes them only once stored", () => {
    const { clip, changes } = loaded();
    clip.edit("hello world");
    const { sent, merged } = clip.toAppendMerging(["one", "two"]);
    // What the append sends holds this device's unsaved text and the entries after it.
    expect(sent.text).toBe("hello world\n\none\n\ntwo");
    expect(clip.text).toBe("hello world");
    clip.applyMerged(merged, sent.generation);
    expect(clip.text).toBe("hello world\n\none\n\ntwo");
    clip.markAppended(sent, [], at(2));
    // Taken as stored text: no save of this device's owes it.
    expect(clip.unsaved).toBe(false);
    expect(changes.at(-1)).toBe("hello world\n\none\n\ntwo");
  });

  it("takes no merged entries into a text loaded anew since the merge was built", () => {
    const { clip } = loaded();
    const { sent, merged } = clip.toAppendMerging(["one"]);
    clip.take(clip.read(server("loaded anew", 3)));
    clip.applyMerged(merged, sent.generation);
    expect(clip.text).toBe("loaded anew");
  });

  it("changes nothing for a save's answer older than a version taken since", () => {
    const { clip } = loaded();
    clip.edit("hello world");
    const older = clip.toSave();
    clip.edit("hello world!");
    clip.markSaved(clip.toSave(), at(3));
    clip.edit("hello world!?");
    clip.markSaved(older, at(2));
    expect(clip.version).toBe(3);
    clip.revert(); // back to what the server holds as last saved
    expect(clip.text).toBe("hello world!");
  });

  it("records an append with what it brought, reverting to them and ignoring an older answer", () => {
    const { clip } = loaded();
    const elsewhere = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(elsewhere);
    replaceText(elsewhere, "hello, theirs", "elsewhere");
    const theirs = encodeChangesSince(elsewhere, before);
    clip.edit("mine, hello");
    const sent = clip.toAppend();
    expect(sent.version).toBe(1);
    clip.markAppended(sent, [theirs], at(3));
    expect([clip.text, clip.version, clip.unsaved]).toEqual(["mine, hello, theirs", 3, false]);

    clip.edit("mine, hello, theirs, unsaved");
    clip.markAppended(sent, [], at(2));
    expect(clip.version).toBe(3);
    clip.revert();
    expect(clip.text).toBe("mine, hello, theirs");
  });

  it("deletes words the server holds only when it deletes some, not words typed and fixed since", () => {
    const { clip } = loaded("hello");
    clip.edit("hello wxrld");
    clip.edit("hello world");
    expect(clip.deletesStoredWords).toBe(false);
    clip.edit("hell world");
    expect(clip.deletesStoredWords).toBe(true);
  });

  it("records an append past an update it can't read, leaving that one out", () => {
    const { clip } = loaded();
    clip.edit("hello!");
    const sent = clip.toAppend();
    const garbled = Uint8Array.from([1, 255, 255, 255]);
    expect(() => clip.markAppended(sent, [garbled], at(3))).not.toThrow();
    expect([clip.text, clip.version, clip.unsaved]).toEqual(["hello!", 3, false]);
  });

  it("tells when its append deletes words a missed update holds, which a fold then drops", () => {
    const { clip } = loaded();
    // Another device typed a word and appended it; this one got the typing live, then deleted it.
    const elsewhere = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(elsewhere);
    replaceText(elsewhere, "hello SECRET", "elsewhere");
    const theirs = encodeChangesSince(elsewhere, before);
    clip.applyRemote(theirs.subarray(1));
    clip.edit("hello");
    expect(clip.deletesStoredWords).toBe(false);
    const sent = clip.toAppend();
    expect(new TextDecoder().decode(sent.update)).not.toContain("SECRET");
    expect(eitherDeletesOthersWords(sent.update, theirs)).toBe(true);
  });

  it("tells nothing of an append that deletes none of what it missed", () => {
    const { clip } = loaded();
    const elsewhere = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(elsewhere);
    replaceText(elsewhere, "hello, theirs", "elsewhere");
    clip.edit("mine, hello");
    const sent = clip.toAppend();
    expect(eitherDeletesOthersWords(sent.update, encodeChangesSince(elsewhere, before))).toBe(
      false,
    );
  });

  it("saves over the version a whole save the server announced moved it to", () => {
    const { clip } = loaded();
    clip.edit("hello!");
    const held = clip.toSave();
    expect(clip.adoptSaved(at(5), Y.decodeSnapshotV2(held.snapshot))).toBe(true);
    expect(clip.version).toBe(5);
    expect([clip.toSave().version, clip.toAppend().version]).toEqual([5, 5]);
  });

  it("counts words deleted unsaved until a save holding the deletion lands", () => {
    const { clip } = loaded("hello world");
    clip.edit("hello");
    expect(clip.unsaved).toBe(true);
    const sent = clip.toSave();
    clip.markSaved(sent, at(2));
    expect(clip.unsaved).toBe(false);
    clip.edit("hel");
    expect(clip.unsaved).toBe(true);
  });

  it("counts a deletion saved once the server's text holds it, however it got there", () => {
    const { clip } = loaded("hello world");
    clip.edit("hello");
    // Another device saved the text as it was, without the deletion.
    expect(clip.adoptSaved(at(2), Y.snapshot(seedDoc("hello world", "hello world")))).toBe(true);
    expect(clip.unsaved).toBe(true);
    // Another device merged the deletion and announced a save of it: only its claim.
    const announced = seedDoc("hello world", "hello world");
    Y.applyUpdateV2(announced, clip.toSave().state.subarray(1));
    expect(clip.adoptSaved(at(3), Y.snapshot(announced))).toBe(true);
    expect(clip.unsaved).toBe(true);
    clip.edit("hell");
    expect(clip.unsaved).toBe(true);
    // Another device merged the deletion and saved it.
    const merged = seedDoc("hello world", "hello world");
    Y.applyUpdateV2(merged, clip.toSave().state.subarray(1));
    clip.take(
      clip.read({
        text: "hell",
        state: encodeState(merged),
        updates: [],
        stored: "hell",
        ...at(4),
      }),
    );
    expect(clip.unsaved).toBe(false);
  });

  it("hands each typed change to its listeners, and nothing it took from elsewhere", () => {
    const { clip } = loaded();
    const typed: number[] = [];
    clip.onTyped((change) => typed.push(change.generation));
    clip.edit("hello!");
    const other = seedDoc("hello", "hello");
    replaceText(other, "hey hello", "elsewhere");
    clip.applyRemote(Y.encodeStateAsUpdateV2(other));
    expect(typed).toEqual([clip.generation]);
    expect(clip.text).toBe("hey hello!");
  });

  it("counts what the editor types, undoes and redoes as typed, undoing only the editor's own", () => {
    const { clip } = loaded();
    const typed: number[] = [];
    clip.onTyped((change) => typed.push(change.generation));
    const { text, undoManager } = clip.editor.get();
    const editor = {};
    undoManager.addTrackedOrigin(editor);
    text.doc?.transact(() => text.insert(5, "!"), editor);
    clip.edit("hello!?"); // set by the page: kept out of the editor's undo
    undoManager.stopCapturing();
    undoManager.undo();
    expect(clip.text).toBe("hello?");
    undoManager.redo();
    expect(clip.text).toBe("hello!?");
    expect(typed).toHaveLength(4);
    expect(clip.unsaved).toBe(true);
  });

  it("hands the editor the doc that replaces its own before the page hears of it", () => {
    const order: string[] = [];
    const clip = new ClipText(() => order.push(`page: ${clip.text}`));
    clip.take(clip.read(server("hello", 1)));
    const before = clip.editor.get();
    clip.editor.subscribe(() => order.push(`editor: ${clip.editor.get().text.toString()}`));
    order.length = 0;
    clip.take(clip.read(server("another seed", 2)));
    expect(order).toEqual(["editor: another seed", "page: another seed"]);
    expect(clip.editor.get()).not.toBe(before);
  });

  it("merges a doc an earlier load kept, its words unsaved until a save holds them", () => {
    const earlier = loaded().clip;
    earlier.edit("hello, kept");
    const draft = earlier.toDraft("c1");
    const { clip } = loaded();
    const typed: number[] = [];
    clip.onTyped(() => typed.push(1));
    expect(clip.restoreKept(draft, "c1")).toEqual([]);
    expect(clip.text).toBe("hello, kept");
    expect(clip.unsaved).toBe(true);
    expect(typed).toHaveLength(1);
    clip.markSaved(clip.toSave(), at(2));
    expect(clip.unsaved).toBe(false);
  });

  it("counts as unsaved only what a kept doc held, never later changes by its client", () => {
    // A duplicated tab finds the original's doc; the original goes on typing.
    const original = loaded().clip;
    original.edit("hello, kept");
    const { clip } = loaded();
    clip.restoreKept(original.toDraft("c1"), "c1");
    clip.markSaved(clip.toSave(), at(2));
    const typing: Uint8Array[] = [];
    original.onTyped((t) => typing.push(t.update));
    original.edit("hello, kept, more");
    for (const update of typing) clip.applyRemote(update);
    expect(clip.text).toBe("hello, kept, more");
    expect(clip.unsaved).toBe(false);
  });

  it("leaves a kept doc of another seed alone", () => {
    const earlier = loaded("other").clip;
    earlier.edit("other, kept");
    const { clip } = loaded();
    // Without the text it was typed over, it can't merge as text either.
    const draft = { ...earlier.toDraft(CREATED), base: null };
    expect(clip.restoreKept(draft, CREATED)).toBeNull();
    expect(clip.text).toBe("hello");
    expect(clip.unsaved).toBe(false);
    expect(clip.restoreKept({ ...draft, text: "not its text" }, CREATED)).toBeNull();
  });

  it("restores a kept doc only into the clip it was typed on, as text when of another seed", () => {
    const earlier = loaded("other").clip;
    earlier.edit("other, kept");
    // Typed over "hello", in a doc grown from another seed.
    const draft = { ...earlier.toDraft("c1"), text: "hello, kept", base: "hello" };
    const { clip } = loaded();
    expect(clip.restoreKept(draft, "c2")).toBeNull();
    expect(clip.restoreKept({ ...draft, createdAt: null }, null)).toBeNull();
    expect(clip.text).toBe("hello");
    expect(clip.restoreKept(draft, "c1")).toEqual([]);
    expect(clip.text).toBe("hello, kept");
  });

  it("merges the server's newer text with words of its own still unsaved", () => {
    const { clip } = loaded();
    clip.edit("hello, mine");
    const incoming = clip.read(server("theirs: hello", 2, seedDoc("hello", "hello")));
    expect(clip.fits(incoming)).toBe(true);
    clip.take(incoming);
    expect(clip.text).toBe("theirs: hello, mine");
    expect(clip.version).toBe(2);
    expect(clip.unsaved).toBe(true);
  });

  it("doesn't fit a text grown from another seed, and takes it in place of its own", () => {
    const { clip } = loaded();
    clip.edit("hello, mine");
    const incoming = clip.read(server("replaced without the CRDT", 2));
    expect(clip.fits(incoming)).toBe(false);
    clip.take(incoming);
    expect(clip.text).toBe("replaced without the CRDT");
    expect(clip.unsaved).toBe(false);
  });

  it("tells its text without its own unsaved changes: others' changes, and its own once saved", () => {
    const { clip } = loaded();
    // Another device's text arrives live, saved nowhere yet.
    const peer = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(peer);
    replaceText(peer, "hello, theirs", "elsewhere");
    clip.applyRemote(Y.encodeStateAsUpdateV2(peer, before));
    clip.edit("mine: hello, theirs");
    expect(clip.sharedText).toBe("hello, theirs");
    clip.markSaved(clip.toSave(), at(2));
    expect(clip.sharedText).toBe("mine: hello, theirs");
    clip.edit("mine: hello, theirs!");
    clip.markAppended(clip.toAppend(), [], at(3));
    expect(clip.sharedText).toBe("mine: hello, theirs!");

    // A save taken from a doc replaced since says nothing of the doc that replaced it.
    clip.edit("unsaved");
    const sent = clip.toSave();
    clip.take(clip.read(server("replaced without the CRDT", 4)));
    expect(clip.sharedText).toBe("replaced without the CRDT");
    clip.markSaved(sent, at(5));
    expect(clip.sharedText).toBe("replaced without the CRDT");
  });

  it("takes the server's version as it is, even below one a forged message claimed", () => {
    const { clip } = loaded();
    expect(clip.adoptSaved(at(1e9), Y.snapshot(new Y.Doc()))).toBe(true);
    clip.take(clip.read(server("hello", 5)));
    expect(clip.version).toBe(5);
  });

  it("takes an announced update only into the doc it was heard for", () => {
    const { clip } = loaded();
    const other = seedDoc("hello", "hello");
    const before = Y.encodeStateVector(other);
    replaceText(other, "hello there", "elsewhere");
    const stored = encodeChangesSince(other, before);
    const heardFor = clip.generation;
    clip.revert(); // the doc replaced while the update was being opened
    expect(clip.mergeAnnouncedUpdate(stored, at(2), heardFor)).toBe(false);
    expect(clip.text).toBe("hello");
    expect(clip.mergeAnnouncedUpdate(stored, at(2), clip.generation)).toBe(true);
    expect([clip.text, clip.version]).toEqual(["hello there", 2]);
  });

  it("takes an announced whole save as held only for the doc it was heard for", () => {
    const { clip } = loaded();
    const heardFor = clip.generation;
    clip.revert();
    expect(clip.adoptSaved(at(3), Y.snapshot(new Y.Doc()), heardFor)).toBe(false);
    expect(clip.version).toBe(1);
  });

  it("takes a saved version without fetching it only when it holds all that was saved", () => {
    const { clip } = loaded();
    const other = seedDoc("hello", "hello");
    replaceText(other, "hello there", "elsewhere");
    expect(clip.adoptSaved(at(2), Y.snapshot(other))).toBe(false);
    clip.applyRemote(Y.encodeStateAsUpdateV2(other));
    expect(clip.adoptSaved(at(2), Y.snapshot(other))).toBe(true);
    expect(clip.adoptSaved(at(1), Y.snapshot(new Y.Doc()))).toBe(true); // older: nothing to fetch
    expect(clip.version).toBe(2);
  });

  it("fetches a saved version whose delete it missed, though it holds every insert", () => {
    const { clip } = loaded("hello world");
    const other = seedDoc("hello world", "hello world");
    textOf(other).delete(5, 6);
    expect(clip.adoptSaved(at(2), Y.snapshot(other))).toBe(false);
    expect(clip.text).toBe("hello world");
  });

  it("says when a change waits for one it missed, or doesn't decode", () => {
    const { clip } = loaded();
    const other = seedDoc("hello", "hello");
    replaceText(other, "hello 1", "elsewhere");
    const before = Y.encodeStateVector(other);
    replaceText(other, "hello 12", "elsewhere");
    const second = Y.encodeStateAsUpdateV2(other, before);
    expect(clip.applyRemote(second)).toBe(false);
    expect(clip.text).toBe("hello");
    expect(clip.applyRemote(Uint8Array.of(1, 2, 3))).toBe(false);
  });

  it("starts an unused name's text where every device on it starts, keeping early words", () => {
    const clip = new ClipText(() => {});
    clip.edit("early");
    clip.startNew();
    const other = new ClipText(() => {});
    other.startNew();
    expect(clip.root).toBe(rootOf(seedDoc("", "")));
    expect(other.root).toBe(clip.root);
    expect(clip.text).toBe("early");
    const start = clip.emptyStart();
    expect(start.text).toBe("");
    clip.markSaved(start, at(1));
    expect(clip.unsaved).toBe(true); // the clip was created empty, without this text
  });

  it("compacts to the seed every device reads after a save without its state, keeping later words", () => {
    const { clip } = loaded();
    clip.edit("hello, big");
    const sent = clip.toSave();
    clip.edit("hello, big, typed since");
    const before = clip.generation;
    clip.markSaved(clip.compact(sent, "stored hello, big").saved, at(2));
    expect(clip.root).toBe(rootOf(seedDoc("hello, big", "stored hello, big")));
    expect(clip.generation).toBe(before + 1);
    expect(clip.text).toBe("hello, big, typed since");
    expect(clip.unsaved).toBe(true);
    const incoming = clip.read({
      text: "hello, big",
      state: null,
      updates: [],
      stored: "stored hello, big",
      ...at(2),
    });
    expect(clip.fits(incoming)).toBe(true);
  });

  it("compacts with only its own changes since the save, leaving another device's to it", () => {
    const { clip: a } = loaded();
    const { clip: b } = loaded();
    const fromB: Uint8Array[] = [];
    b.onTyped(({ update }) => fromB.push(update));
    a.edit("A hello");
    const sent = a.toSave();
    // B's text arrives while A's save, past the state's cap, is in flight.
    b.edit("hello W");
    for (const update of fromB.splice(0)) a.applyRemote(update);
    a.markSaved(a.compact(sent, "stored A hello").saved, at(2));
    expect(a.text).toBe("A hello");

    // B takes the text A saved, its own text merged in as text (`ClipDisplay`), and both sync.
    const incoming = b.read({
      text: "A hello",
      state: null,
      updates: [],
      stored: "stored A hello",
      ...at(2),
    });
    expect(b.fits(incoming)).toBe(false);
    expect(b.sharedText).toBe("hello");
    const merged = mergeText(b.sharedText ?? "", b.text, incoming.text);
    b.take(incoming);
    b.edit(merged?.text ?? "");
    for (const update of fromB.splice(0)) a.applyRemote(update);
    expect([a.text, b.text]).toEqual(["A hello W", "A hello W"]);
  });

  it("tells no text without its own unsaved changes while another device's change waits on them", () => {
    const { clip: a } = loaded();
    const { clip: b } = loaded();
    const fromA: Uint8Array[] = [];
    a.onTyped(({ update }) => fromA.push(update));
    b.onTyped(({ update }) => void a.applyRemote(update));
    a.edit("hello A");
    for (const update of fromA.splice(0)) b.applyRemote(update);
    b.edit("hello A B"); // typed right after A's unsaved word, so it waits on it in A's base
    expect(a.text).toBe("hello A B");
    expect(a.sharedText).toBeNull();
    a.markSaved(a.toSave(), at(2));
    expect(a.sharedText).toBe("hello A B");
  });

  it("gives its text up to be offered when a compaction can't merge it", () => {
    const { clip: a } = loaded();
    const { clip: b } = loaded();
    const fromA: Uint8Array[] = [];
    a.onTyped(({ update }) => fromA.push(update));
    b.onTyped(({ update }) => void a.applyRemote(update));
    a.edit("hello A");
    const sent = a.toSave();
    a.edit("hello A2");
    for (const update of fromA.splice(0)) b.applyRemote(update);
    b.edit("hello A2 B"); // waits on A's word typed after the save, which the save doesn't hold

    const { saved, conflicts, givenUp } = a.compact(sent, "stored hello A");
    a.markSaved(saved, at(2));
    expect(a.text).toBe("hello A");
    expect(conflicts).toEqual([]);
    expect(givenUp).toBe("hello A2 B");
  });

  it("keeps its text whole in a compaction when nothing came from elsewhere since the save", () => {
    const { clip } = loaded();
    clip.edit("hello A");
    const sent = clip.toSave();
    clip.edit("a different text altogether");
    const { conflicts, givenUp } = clip.compact(sent, "stored hello A");
    expect(clip.text).toBe("a different text altogether");
    expect([conflicts, givenUp]).toEqual([[], null]);
  });

  it("says a change applied though changes an earlier one left waiting still wait", () => {
    const { clip } = loaded();
    const other = seedDoc("hello", "hello");
    replaceText(other, "hello 1", "elsewhere");
    const before = Y.encodeStateVector(other);
    replaceText(other, "hello 12", "elsewhere");
    expect(clip.applyRemote(Y.encodeStateAsUpdateV2(other, before))).toBe(false); // waits on "1"
    const third = seedDoc("hello", "hello");
    replaceText(third, "hey hello", "elsewhere");
    expect(clip.applyRemote(Y.encodeStateAsUpdateV2(third))).toBe(true);
    expect(clip.text).toBe("hey hello");
  });

  it("drops its unsaved words back to the server's text", () => {
    const { clip } = loaded();
    clip.edit("hello, unsaved");
    const before = clip.generation;
    clip.revert();
    expect(clip.generation).toBe(before + 1);
    expect(clip.text).toBe("hello");
    expect(clip.unsaved).toBe(false);
    clip.edit("hello again");
    expect(clip.text).toBe("hello again");
  });

  it("says which clip the version it saves over is of", () => {
    const { clip } = loaded();
    expect(clip.toSave()).toMatchObject(at(1));
    const madeAgain = { version: 1, createdAt: "2026-01-02T00:00:00.000Z" };
    clip.take(clip.read({ ...server("another clip", 1), ...madeAgain }));
    expect(clip.toSave()).toMatchObject(madeAgain);
    // A save that made a clip at version 1 commits, though the doc held a later version of another.
    clip.take(clip.read(server("hello", 3)));
    clip.markSaved(clip.toSave(), madeAgain);
    expect(clip.toSave()).toMatchObject(madeAgain);
  });

  it("empties to no seed at all, so the next server text it takes fits", () => {
    const { clip } = loaded();
    clip.clear();
    // An empty text claims no version, so it can't be saved over the clip's.
    expect([clip.text, clip.root, clip.version, clip.createdAt]).toEqual(["", undefined, 0, null]);
    const incoming = clip.read(server("other seed", 5));
    expect(clip.fits(incoming)).toBe(true);
    clip.take(incoming);
    expect(clip.text).toBe("other seed");
    expect(clip.root).toBe(rootOf(seedDoc("other seed", "other seed")));
  });

  it("reads a state that doesn't hold the server's text as no state, seeding the text", () => {
    const { clip } = loaded();
    const stale = seedDoc("hello", "hello");
    const incoming = clip.read({
      text: "new",
      state: encodeState(stale),
      updates: [],
      stored: "new",
      ...at(2),
    });
    expect(textOf(incoming.doc).toString()).toBe("new");
    expect(clip.fits(incoming)).toBe(false);
  });
});
