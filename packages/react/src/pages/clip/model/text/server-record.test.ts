import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  encodeChangesSince,
  encodeState,
  replaceText,
  seedDoc,
  textOf,
  vectorOf,
} from "#/shared/crdt";
import { ServerRecord, type SentDoc, type SentUpdate } from "./server-record";

const CREATED = "2026-01-01T00:00:00.000Z";
const OTHER_CLIP = "2026-02-01T00:00:00.000Z";
const at = (version: number, createdAt = CREATED) => ({ version, createdAt });
const NO_DELETES = Y.createDeleteSet();

/** A doc grown from the seed of `text`, as the server holds it. */
const seeded = (text = "hello") => seedDoc(text, text);

function sent(doc: Y.Doc): SentDoc {
  return {
    text: textOf(doc).toString(),
    state: encodeState(doc),
    vector: Y.encodeStateVector(doc),
    snapshot: Y.encodeSnapshotV2(Y.snapshot(doc)),
  };
}

/** What `doc` holds beyond `since`, as an appended save sends it. */
function appended(doc: Y.Doc, since: Y.Doc): SentUpdate {
  return {
    update: encodeChangesSince(doc, Y.encodeStateVector(since)),
    vector: Y.encodeStateVector(doc),
    snapshot: Y.encodeSnapshotV2(Y.snapshot(doc)),
  };
}

/** A record that took `doc` at version 1, and a copy of the doc this device edits. */
function recorded(doc = seeded()) {
  const record = new ServerRecord();
  record.recordLoaded(doc, textOf(doc).toString(), at(1));
  const local = new Y.Doc();
  Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(doc));
  return { record, local };
}

describe("ServerRecord", () => {
  it("records no version and no clip before it takes any", () => {
    const record = new ServerRecord();
    expect(record.version).toBe(0);
    expect(record.createdAt).toBeNull();
    expect(record.unsavedIn(new Y.Doc(), NO_DELETES)).toBe(false);
  });

  it("misses what a doc typed past the text it took, until a save of it is recorded", () => {
    const { record, local } = recorded();
    expect(record.unsavedIn(local, NO_DELETES)).toBe(false);
    replaceText(local, "hello world", "set");
    expect(record.unsavedIn(local, NO_DELETES)).toBe(true);
    record.markSaved(sent(local), at(2));
    expect(record.version).toBe(2);
    expect(record.unsavedIn(local, NO_DELETES)).toBe(false);
  });

  it("ignores a save's answer older than the version recorded, on the same clip only", () => {
    const { record, local } = recorded();
    record.advance(3);
    record.markSaved(sent(local), at(2));
    expect(record.version).toBe(3);
    record.markSaved(sent(local), at(2, OTHER_CLIP));
    expect(record).toMatchObject({ version: 2, createdAt: OTHER_CLIP });
  });

  it("misses this device's deletes until a recorded save holds them", () => {
    const { record, local } = recorded(seeded("hello world"));
    let deleted = Y.createDeleteSet();
    local.on("afterTransaction", (tr: Y.Transaction) => {
      deleted = Y.mergeDeleteSets([deleted, tr.deleteSet]);
    });
    replaceText(local, "hello", "set");
    expect(record.unsavedIn(local, deleted)).toBe(true);
    record.markSaved(sent(local), at(2));
    expect(record.unsavedIn(local, deleted)).toBe(false);
  });

  it("adopts the server's announced save only when the doc holds all of it, moving to its version", () => {
    const { record, local } = recorded();
    const elsewhere = seeded();
    replaceText(elsewhere, "hello there", "elsewhere");
    expect(record.adoptSaved(local, at(2), Y.snapshot(elsewhere))).toBe(false);
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(elsewhere));
    expect(record.adoptSaved(local, at(2), Y.snapshot(elsewhere))).toBe(true);
    expect(Y.decodeStateVector(record.encodedVector())).toEqual(Y.snapshot(elsewhere).sv);
    expect(record.adoptSaved(local, at(1), Y.snapshot(seeded("other")))).toBe(true);
    expect(record.version).toBe(2);
  });

  it("counts an update the server stored at the next version, its own changes too, and no other", () => {
    const { record, local } = recorded();
    const base = seeded();
    replaceText(local, "hello world", "set");
    const stored = appended(local, base).update;
    expect(record.markStored(stored, at(3), vectorOf(local))).toBe(false);
    expect(record.markStored(stored, at(2, OTHER_CLIP), vectorOf(local))).toBe(false);
    expect(record.version).toBe(1);
    expect(record.markStored(stored, at(2), vectorOf(local))).toBe(true);
    expect(record.version).toBe(2);
    expect(record.unsavedIn(local, NO_DELETES)).toBe(false);
    expect(textOf(record.revert()).toString()).toBe("hello world");
  });

  it("never counts this device's own changes as saved on another device's word", () => {
    const { record, local } = recorded(seeded("hello world"));
    let deleted = Y.createDeleteSet();
    local.on("afterTransaction", (tr: Y.Transaction) => {
      deleted = Y.mergeDeleteSets([deleted, tr.deleteSet]);
    });
    replaceText(local, "hello mine", "set");
    // Another device heard all of it, and says it saved it.
    const elsewhere = new Y.Doc();
    Y.applyUpdateV2(elsewhere, Y.encodeStateAsUpdateV2(local));
    expect(record.adoptSaved(local, at(2), Y.snapshot(elsewhere))).toBe(true);

    expect(record.unsavedIn(local, deleted)).toBe(true);
    // Its deletion of words the server held still needs a whole save: only proof drops them.
    expect(record.deletesStoredWords(local, deleted)).toBe(true);
    expect(record.deletesBeyondKnown(local, deleted)).toBe(true);
    const counted = Y.decodeStateVector(record.encodedVector());
    expect(counted.get(local.clientID)).toBeUndefined();
    // Its own save's answer proves them.
    record.markSaved(sent(local), at(2));
    expect(record.unsavedIn(local, deleted)).toBe(false);
    expect(record.deletesStoredWords(local, deleted)).toBe(false);
  });

  it("appends a restored load's words though another device's snapshot names them", () => {
    const { record, local } = recorded();
    const kept = new Y.Doc();
    Y.applyUpdateV2(kept, Y.encodeStateAsUpdateV2(local));
    replaceText(kept, "hello again", "set");
    record.countRestored(kept);
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(kept));
    expect(record.adoptSaved(local, at(2), Y.snapshot(kept))).toBe(true);
    const update = encodeChangesSince(local, record.encodedVector());
    expect(Y.parseUpdateMetaV2(update.subarray(1)).to.get(kept.clientID)).toBeGreaterThan(0);
  });

  it("takes no announced save or catch-up of another clip under the name", () => {
    const { record, local } = recorded();
    const snapshot = Y.snapshot(local);
    expect(record.adoptSaved(local, at(5, OTHER_CLIP), snapshot)).toBe(false);
    // Not even at a version no newer than the one recorded: it says nothing of this clip.
    expect(record.adoptSaved(local, at(1, OTHER_CLIP), snapshot)).toBe(false);
    expect(record.recordCaughtUp(local, snapshot, [], at(6, OTHER_CLIP), vectorOf(local))).toBe(
      false,
    );
    expect(record).toMatchObject({ version: 1, createdAt: CREATED });
  });

  it("counts as saved by an append only what its update carried", () => {
    const { record, local } = recorded();
    replaceText(local, "hello world", "set");
    // An update that left this device's words out, though the doc holding them sent it.
    const sentWithout = {
      ...appended(local, local),
      update: encodeChangesSince(local, Y.encodeStateVector(local)),
    };
    record.markAppended(sentWithout, [], at(2), vectorOf(local));
    expect(record.unsavedIn(local, NO_DELETES)).toBe(true);
  });

  it("counts the restored words of an earlier load only once a save of its own holds them", () => {
    const { record, local } = recorded();
    const kept = new Y.Doc();
    Y.applyUpdateV2(kept, Y.encodeStateAsUpdateV2(local));
    replaceText(kept, "hello again", "set");
    record.countRestored(kept);
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(kept));
    expect(record.adoptSaved(local, at(2), Y.snapshot(kept))).toBe(true);
    expect(record.unsavedIn(local, NO_DELETES)).toBe(true);
  });

  it("keeps what it counted when an older announcement holds less", () => {
    const { record, local } = recorded();
    const elsewhere = seeded();
    const older = Y.snapshot(elsewhere);
    replaceText(elsewhere, "hello there", "elsewhere");
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(elsewhere));
    expect(record.adoptSaved(local, at(3), Y.snapshot(elsewhere))).toBe(true);
    expect(record.adoptSaved(local, at(2), older)).toBe(true);
    expect(Y.decodeStateVector(record.encodedVector())).toEqual(Y.snapshot(elsewhere).sv);
  });

  it("reverts to the text last saved, recording it as all the server holds", () => {
    const { record, local } = recorded();
    replaceText(local, "hello world", "set");
    record.markSaved(sent(local), at(2));
    replaceText(local, "hello world!", "set");
    const reverted = record.revert();
    expect(textOf(reverted).toString()).toBe("hello world");
    expect(record.unsavedIn(reverted, NO_DELETES)).toBe(false);
  });

  it("reverts to the version of the text it holds, behind one a catch-up counted", () => {
    const { record, local } = recorded();
    const elsewhere = seeded();
    replaceText(elsewhere, "hello there", "elsewhere");
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(elsewhere));
    expect(record.recordCaughtUp(local, Y.snapshot(elsewhere), [], at(4), vectorOf(local))).toBe(
      true,
    );
    expect(record.version).toBe(4);
    // The catch-up's state never reached this tab: the reverted text is the one taken at 1.
    expect(textOf(record.revert()).toString()).toBe("hello");
    expect(record.version).toBe(1);
  });

  it("clears to no version, reverting to an empty doc", () => {
    const { record } = recorded();
    record.clear();
    expect(record).toMatchObject({ version: 0, createdAt: null });
    expect(textOf(record.revert()).toString()).toBe("");
  });

  it("misses a restored doc's words until a save holds them, or the doc goes", () => {
    const { record, local } = recorded();
    const kept = new Y.Doc();
    Y.applyUpdateV2(kept, Y.encodeStateAsUpdateV2(local));
    replaceText(kept, "hello again", "set");
    record.countRestored(kept);
    // The restored words count even before a doc holds them: they are this device's.
    expect(record.unsavedIn(local, NO_DELETES)).toBe(true);
    record.forgetRestored();
    expect(record.unsavedIn(local, NO_DELETES)).toBe(false);
    record.countRestored(kept);
    record.markSaved(sent(kept), at(2));
    expect(record.unsavedIn(kept, NO_DELETES)).toBe(false);
  });

  it("ignores an append's answer older than the version recorded", () => {
    const { record, local } = recorded();
    const base = seeded();
    replaceText(local, "hello world", "set");
    record.advance(3);
    record.markAppended(appended(local, base), [], at(2), vectorOf(local));
    expect(record.version).toBe(3);
    expect(record.unsavedIn(local, NO_DELETES)).toBe(true);
  });

  it("counts an append after the missed updates it can read, leaving out one of another format", () => {
    const { record, local } = recorded();
    const base = seeded();
    replaceText(local, "hello world", "set");
    const unknown = Uint8Array.of(9, 1, 2, 3);
    record.markAppended(appended(local, base), [unknown], at(3), vectorOf(local));
    expect(record.version).toBe(3);
    expect(record.unsavedIn(local, NO_DELETES)).toBe(false);
    expect(textOf(record.revert()).toString()).toBe("hello world");
  });
});
