import * as Y from "yjs";
import {
  applyStored,
  docFromState,
  docOfStored,
  encodeChangesSince,
  encodeState,
  holdsSnapshot,
  removeUnstorable,
  replaceText,
  rootOf,
  seedDoc,
  textOf,
  vectorOf,
} from "#/shared/crdt";
import { mergeText } from "#/shared/lib";
import type {
  DraftDoc,
  Incoming,
  MergingAppend,
  ServerText,
  TextToAppend,
  TextToSave,
} from "./clip-text.types";
import { ServerRecord } from "./server-record";
import { ELSEWHERE, RESTORED, SAVE_REMOVED, SET, TextDoc } from "./text-doc";
import type { ClipVersion } from "../../lib/clip-order";
import { asParagraph } from "../../lib/entry-paragraph";

/**
 * The clip's text on this device, its doc (`TextDoc`) checked against what the server holds:
 * which of this device's edits no save holds yet, and the server version it last saw.
 */
export class ClipText extends TextDoc {
  private readonly server = new ServerRecord();
  private readonly removedListeners = new Set<(count: number) => void>();

  /** Calls `listener` with how many characters `toSave` removed, to tell the person. */
  onRemovedUnstorable(listener: (count: number) => void) {
    this.removedListeners.add(listener);
    return () => void this.removedListeners.delete(listener);
  }

  /**
   * The server version this text is counted at (`ServerRecord.version`): a load taken (`take`), a
   * save's or an append's response, a stale refusal's catch-up, an announced save the text holds
   * (`adoptSaved`) or merged as the next version (`mergeAnnouncedUpdate`), and a change bringing
   * no text (`advance`) move it; `revert` moves it back to the text reverted to, `clear` to 0.
   */
  get version() {
    return this.server.version;
  }

  /** The clip `version` is of, by its `createdAt`; null while the doc holds none. */
  get createdAt() {
    return this.server.createdAt;
  }

  /** Whether this device typed or deleted text that no save the server confirmed holds. */
  get unsaved() {
    return this.server.unsavedIn(this.doc, this.ownDeletes);
  }

  /**
   * Whether the text deletes text the server is known to hold (`ServerRecord.deletesStoredWords`):
   * a save then sends the whole text and state, which leave them out, rather than an update the
   * server would keep them beside.
   */
  get deletesStoredWords() {
    return this.server.deletesStoredWords(this.doc, this.ownDeletes);
  }

  /**
   * Whether the text deletes anything the server isn't known to have deleted, text a save on
   * its way carries included (`ServerRecord.deletesBeyondKnown`): a save sent beside that one
   * then sends the whole text and state.
   */
  get deletesBeyondKnown() {
    return this.server.deletesBeyondKnown(this.doc, this.ownDeletes);
  }

  /**
   * Roots the text in the empty start every device on an unused name shares (`startNew`), and
   * returns that start alone as a save, to create the clip without this device's text.
   */
  emptyStart(): TextToSave {
    this.startNew();
    const seed = seedDoc("", "");
    const start = {
      text: "",
      state: encodeState(seed),
      vector: Y.encodeStateVector(seed),
      snapshot: Y.encodeSnapshotV2(Y.snapshot(seed)),
      version: this.version,
      createdAt: this.createdAt,
      generation: this.generation,
    };
    seed.destroy();
    return start;
  }

  /**
   * Reads the server's text into a doc: its state when that holds the text, else a seed of it,
   * with the updates saved since merged in.
   */
  read(server: ServerText): Incoming {
    const doc = docOfStored(server);
    const text = textOf(doc).toString();
    return { doc, text, version: server.version, createdAt: server.createdAt };
  }

  /**
   * Takes the server's text, which says what the server holds now: merged into this one when it
   * fits, in its place otherwise. The caller never hands it a version older than one it saw.
   */
  take(incoming: Incoming) {
    const { doc } = incoming;
    this.server.recordLoaded(doc, incoming.text, incoming);
    if (this.fits(incoming)) {
      Y.applyUpdateV2(this.doc, Y.encodeStateAsUpdateV2(doc), ELSEWHERE);
      doc.destroy();
    } else this.replace(doc);
  }

  /** This device's doc, typed on the clip created at `createdAt`, for a later load to `restore`. */
  toDraft(createdAt: string | null): DraftDoc {
    return { text: this.text, state: encodeState(this.doc), createdAt, base: this.sharedText };
  }

  /**
   * Merges a doc an earlier load of this tab kept, unsaved until a save holds all it held.
   * Returns false, changing nothing, unless it grew from this text's seed.
   */
  private restore(draft: DraftDoc): boolean {
    const kept = docFromState(draft.state, draft.text);
    const fits = kept !== null && this.root !== undefined && rootOf(kept) === this.root;
    if (fits) {
      this.server.countRestored(kept);
      Y.applyUpdateV2(this.doc, Y.encodeStateAsUpdateV2(kept), RESTORED);
    }
    kept?.destroy();
    return fits;
  }

  /**
   * Merges a doc this device kept, typed on the clip made at `createdAt`, by its CRDT or else as
   * text. Returns the parts of it that didn't merge; null, changing nothing, when it was typed on
   * another clip, or can't merge.
   */
  restoreKept(draft: DraftDoc, createdAt: string | null): string[] | null {
    const sameClip = draft.createdAt !== null && draft.createdAt === createdAt;
    if (!sameClip) return null;
    return this.restore(draft) ? [] : this.mergeAsText(draft);
  }

  /**
   * Makes the changes a kept doc of another seed made to the text it was typed over again on
   * this text, as edits of this device's. Returns the parts of it that didn't merge
   * (`TextMerge.conflicts`); null, changing nothing, when it kept no such text or the merge gives
   * up.
   */
  private mergeAsText(draft: DraftDoc): string[] | null {
    if (draft.base === null) return null;
    const merged = mergeText(draft.base, draft.text, this.text);
    if (!merged) return null;
    replaceText(this.doc, merged.text, SET);
    return merged.conflicts;
  }

  /**
   * Removes from the doc each character of the text no clip can store (`removeUnstorable`: a NUL
   * another device's append brought), an edit of this device's the others merge, made as
   * `SAVE_REMOVED` and told to `onRemovedUnstorable`.
   */
  private removeUnstorable() {
    const removed = removeUnstorable(this.doc, SAVE_REMOVED);
    if (removed > 0) for (const listener of this.removedListeners) listener(removed);
  }

  /**
   * The text and its doc, to save whole, after removing what no clip can store
   * (`removeUnstorable`), which the server would refuse for good: an edit of the doc, which a
   * caller whose save fails leaves to the next save (`ClipSession.saveIfUnsaved`).
   */
  toSave(): TextToSave {
    this.removeUnstorable();
    return this.toSaveAt(this.version);
  }

  private toSaveAt(version: number): TextToSave {
    return {
      text: this.text,
      state: encodeState(this.doc),
      vector: Y.encodeStateVector(this.doc),
      snapshot: Y.encodeSnapshotV2(Y.snapshot(this.doc)),
      version,
      createdAt: this.createdAt,
      generation: this.generation,
    };
  }

  /**
   * What this doc holds beyond what the server is known to, to append, without the text
   * deleted from it.
   */
  toAppend(): TextToAppend {
    return {
      text: this.text,
      update: encodeChangesSince(this.doc, this.server.encodedVector()),
      vector: Y.encodeStateVector(this.doc),
      snapshot: Y.encodeSnapshotV2(Y.snapshot(this.doc)),
      version: this.version,
      createdAt: this.createdAt,
      generation: this.generation,
    };
  }

  /**
   * `toAppend` with each of `entries` after the text, a paragraph of its own (`asParagraph`),
   * built in a copy of the doc: the doc itself, and what the person sees, stay as they are until
   * the server stored it (`applyMerged`), so entries another device merged first are never shown
   * twice.
   */
  toAppendMerging(entries: readonly string[]): MergingAppend {
    const aside = new Y.Doc();
    Y.applyUpdateV2(aside, Y.encodeStateAsUpdateV2(this.doc));
    const text = textOf(aside);
    for (const entry of entries) text.insert(text.length, asParagraph(text.toString(), entry));
    const sent = {
      text: text.toString(),
      update: encodeChangesSince(aside, this.server.encodedVector()),
      vector: Y.encodeStateVector(aside),
      snapshot: Y.encodeSnapshotV2(Y.snapshot(aside)),
      version: this.version,
      createdAt: this.createdAt,
      generation: this.generation,
    };
    const merged = encodeChangesSince(aside, Y.encodeStateVector(this.doc));
    aside.destroy();
    return { sent, merged };
  }

  /**
   * Takes the entries a merging append held (`MergingAppend.merged`), which the server stored,
   * as text from elsewhere: no save of this device's owes them. Nothing for a doc replaced since
   * `generation`, which the load that replaced it brought them to.
   */
  applyMerged(merged: Uint8Array, generation: number) {
    if (generation === this.generation) applyStored(this.doc, [merged], ELSEWHERE);
  }

  /**
   * The server holds `sent` at `at`. A response older than a version taken since changes nothing
   * the server is counted to hold; the text it carried still joins the text its changes were typed
   * over (`sharedText`), as a save holds it.
   */
  markSaved(sent: TextToSave, at: ClipVersion) {
    this.server.markSaved(sent, at);
    if (sent.generation === this.generation) applyStored(this.shared, [sent.state]);
  }

  /**
   * The server appended `sent` at `at`, after `missed`, the stored updates other devices saved
   * since the version it was sent over: merges those, and records that it holds all of them. A
   * response older than a version taken since changes nothing.
   */
  markAppended(sent: TextToAppend, missed: Uint8Array[], at: ClipVersion) {
    if (this.server.isEarlierVersion(at)) return;
    applyStored(this.doc, missed, ELSEWHERE);
    this.server.markAppended(sent, missed, at, vectorOf(this.doc));
    if (sent.generation === this.generation) applyStored(this.shared, [sent.update]);
  }

  /**
   * Merges what a save refused as behind lacked: the `updates` stored on top of the server's
   * state, which `snapshot` holds, at `at`. The updates merge either way. Returns whether this
   * doc then holds all the server does, recorded as the server's (`ServerRecord.recordCaughtUp`);
   * false, recording nothing, when it lacks some of the state, which only loading the clip brings.
   */
  catchUp(snapshot: Y.Snapshot, updates: Uint8Array[], at: ClipVersion): boolean {
    applyStored(this.doc, updates, ELSEWHERE);
    if (!holdsSnapshot(this.doc, snapshot)) return false;
    return this.server.recordCaughtUp(this.doc, snapshot, updates, at, vectorOf(this.doc));
  }

  /** A Yjs snapshot (V2) of what the server is known to hold, for the other devices. */
  serverSnapshot(): Uint8Array {
    return this.server.snapshot();
  }

  /**
   * Regrows the doc from the seed of `sent.text` alone, stored as `stored`: the doc a save of that
   * text without its state leaves every reader with. Its history goes, so a state past the cap is
   * small again. This device's changes since `sent` was taken are made again on it; those from
   * elsewhere since are their authors' to make again. Returns `sent` as that seed, for
   * `markSaved`, with the text of this device's that didn't merge (`conflicts`), or all of its
   * text (`givenUp`) when it can't merge.
   */
  compact(
    sent: TextToSave,
    stored: string,
  ): { saved: TextToSave; conflicts: string[]; givenUp: string | null } {
    const typed = this.text;
    // The server holds `sent` now: only what this device changed since is its own to make again.
    if (sent.generation === this.generation) applyStored(this.shared, [sent.state]);
    const base = this.sharedText;
    // Nothing came from elsewhere since: all the text on screen is this device's to keep.
    const nothingElse = base === sent.text;
    const merged = nothingElse
      ? { text: typed, conflicts: [] }
      : base === null
        ? null
        : mergeText(base, typed, sent.text);
    const seed = seedDoc(sent.text, stored);
    this.replace(seed);
    const saved = this.toSaveAt(sent.version);
    if (merged) replaceText(this.doc, merged.text, SET);
    const givenUp = merged || typed === sent.text ? null : typed;
    return { saved, conflicts: merged?.conflicts ?? [], givenUp };
  }

  /**
   * The server announced a save of the whole text, holding what `snapshot` holds, at `at`.
   * Returns whether this text holds all of it, its deletes too, so it needn't fetch that version
   * and saves over it from now on, or `at` is no newer than the version recorded
   * (`ServerRecord.adoptSaved`); false for a doc replaced since the announcement was heard for the
   * one `generation` counts.
   */
  adoptSaved(at: ClipVersion, snapshot: Y.Snapshot, generation = this.generation): boolean {
    if (generation !== this.generation) return false;
    return this.server.adoptSaved(this.doc, at, snapshot);
  }

  /**
   * Merges `stored`, another save's update the server announced it stored at `at`, heard for the
   * doc `generation` counts, and records it as the server's when `at` is the version right after
   * the one this text is at, which it then is at: returns true. False for any other version (the
   * update merged all the same), and for a doc replaced since, which it never reaches.
   */
  mergeAnnouncedUpdate(stored: Uint8Array, at: ClipVersion, generation: number): boolean {
    if (generation !== this.generation) return false;
    applyStored(this.doc, [stored], ELSEWHERE);
    return this.server.markStored(stored, at, vectorOf(this.doc));
  }

  /** The server's text is unchanged at `version` (a change to a setting moved it). */
  advance(version: number) {
    this.server.advance(version);
  }

  /**
   * Empties the text, as when it can't be read (locked), until the server's is taken. It claims
   * no version: a save of this empty text over one would replace the clip's text with nothing.
   */
  clear() {
    this.replace(new Y.Doc());
    this.server.clear();
  }

  /**
   * Drops this device's unsaved edits, showing the server's text as last taken or saved, at the
   * version that text is of (`ServerRecord.revert`).
   */
  revert() {
    this.replace(this.server.revert());
  }

  protected override replace(doc: Y.Doc) {
    this.server.forgetRestored();
    super.replace(doc);
  }
}
