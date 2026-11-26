import * as Y from "yjs";
import {
  applyStored,
  deletesOf,
  docFromState,
  encodeState,
  hasOwnChangesBeyond,
  holdsDeletes,
  holdsSnapshot,
  vectorOf,
  type DeleteSet,
} from "#/shared/crdt";
import { heldIn, mergeHeld, nothingHeld, storedHolds, type Held } from "./held-changes";
import { compareClipVersions, isNextVersion, type ClipVersion } from "../../lib/clip-order";

/** What an appended save sent: the update, and what the doc it was taken from held. */
export type SentUpdate = { update: Uint8Array; vector: Uint8Array; snapshot: Uint8Array };

/** A doc as a save sent it: its state, its text, and the changes it holds, counted. */
export type SentDoc = {
  text: string;
  state: Uint8Array;
  vector: Uint8Array;
  /** A Yjs snapshot (V2) of the doc: its vector and its deletes. */
  snapshot: Uint8Array;
};

/** What a save sent holds: its doc's vector and deletes. */
function heldBy(sent: SentDoc | SentUpdate): Held {
  return {
    vector: Y.decodeStateVector(sent.vector),
    deletes: Y.decodeSnapshotV2(sent.snapshot).ds,
  };
}

/**
 * What the server holds of the clip's text as far as this device knows, and that text, to revert
 * to. This device's own changes count as stored only once `proven` by the server's own word.
 */
export class ServerRecord {
  // From what the server itself sent or answered this device: a load, its saves, stored updates.
  private proven: Held = nothingHeld();
  // `proven`, and what other devices say they saved, which is only their claim.
  private known: Held = nothingHeld();
  private saved: { state: Uint8Array; text: string; updates: Uint8Array[] } | null = null;
  /**
   * The version `saved` is the server's whole text at: behind `at` once a catch-up counted a
   * state this device never got the bytes of.
   */
  private savedAt = 0;
  // What a doc kept by an earlier load held, its words this device's until a save holds them.
  private restored: Held | null = null;
  private at = 0;
  private clip: string | null = null;

  /** The server version the record counts. */
  get version() {
    return this.at;
  }

  /** The clip `version` is of, by its `createdAt`; null while the record holds none. */
  get createdAt() {
    return this.clip;
  }

  /** Records `doc`, read from the server, as its text at `at`. */
  recordLoaded(doc: Y.Doc, text: string, at: ClipVersion) {
    this.saved = { state: encodeState(doc), text, updates: [] };
    this.prove(heldIn(doc), { replace: true });
    this.at = this.savedAt = at.version;
    this.clip = at.createdAt;
  }

  /**
   * The server holds `sent` at `at`; an answer older than a version recorded since changes
   * nothing.
   */
  markSaved(sent: SentDoc, at: ClipVersion) {
    if (this.isEarlierVersion(at)) return;
    this.saved = { state: sent.state, text: sent.text, updates: [] };
    this.prove(heldBy(sent), { replace: true });
    this.at = this.savedAt = at.version;
    this.clip = at.createdAt;
  }

  /**
   * The server appended `sent` at `at`, after `missed`, the stored updates others saved since the
   * version it was sent over: it holds all of them on top of what it held. An answer older than a
   * version recorded since changes nothing. Each missed update counts no further than `held`, the
   * doc's state vector once they were merged (`storedHolds`).
   */
  markAppended(
    sent: SentUpdate,
    missed: readonly Uint8Array[],
    at: ClipVersion,
    held: Map<number, number>,
  ) {
    if (this.isEarlierVersion(at)) return;
    // What the update carried, not all the doc it came from held: the server holds no more.
    this.prove(mergeHeld(storedHolds([sent.update, ...missed], held)));
    if (this.saved) {
      this.saved = { ...this.saved, updates: [...this.saved.updates, ...missed, sent.update] };
    }
    if (this.savedAt === this.at) this.savedAt = at.version;
    this.at = at.version;
    this.clip = at.createdAt;
  }

  /** Counts `held` as the server's, proven; `replace`: it is all the server holds. */
  private prove(held: Held, { replace = false } = {}) {
    this.proven = replace ? held : mergeHeld([this.proven, held]);
    this.known = replace ? held : mergeHeld([this.known, held]);
  }

  /**
   * Whether `at` is an earlier version of the clip recorded; never for another clip, even one made
   * before it (`ClipState.isOlderThanShown` tells those).
   */
  isEarlierVersion(at: ClipVersion) {
    const { clip } = this;
    const sameClip = clip === at.createdAt;
    return sameClip && compareClipVersions(at, { createdAt: clip, version: this.at }) === "older";
  }

  /** A Yjs snapshot (V2) of what the server holds, for the other devices. */
  snapshot(): Uint8Array {
    return Y.encodeSnapshotV2(Y.createSnapshot(this.known.deletes, this.known.vector));
  }

  /** What the server holds, counted, as an encoded state vector. */
  encodedVector(): Uint8Array {
    return Y.encodeStateVector(this.known.vector);
  }

  /**
   * The server announced another save of the whole text at `at`, of a state its device says
   * holds what `snapshot` holds. Returns true when `doc` holds all of it, deletes too, recording
   * `at` as caught up with it (`recordCaughtUp`), or when the version is no newer than the one
   * recorded; false, recording nothing, when `doc` lacks some of it or `at` is of another clip.
   */
  adoptSaved(doc: Y.Doc, at: ClipVersion, snapshot: Y.Snapshot): boolean {
    if (at.createdAt !== this.clip) return false;
    if (at.version <= this.at) return true;
    if (!holdsSnapshot(doc, snapshot)) return false;
    return this.recordCaughtUp(doc, snapshot, [], at, vectorOf(doc));
  }

  /**
   * The server stored `stored`, an update `doc` merged, at `at`, the version right after the one
   * recorded, of the same clip: it holds it on top of what it held, each change counted no further
   * than `held` (`storedHolds`). Returns false, recording nothing, for any other version.
   */
  markStored(stored: Uint8Array, at: ClipVersion, held: Map<number, number>): boolean {
    if (!isNextVersion(at, { createdAt: this.clip, version: this.at })) return false;
    this.prove(mergeHeld(storedHolds([stored], held)));
    if (this.saved) this.saved = { ...this.saved, updates: [...this.saved.updates, stored] };
    if (this.savedAt === this.at) this.savedAt = at.version;
    this.at = at.version;
    return true;
  }

  /**
   * A save refused as behind brought what the server holds at `at`: its stored state, as
   * `snapshot`, and the stored updates on top of it, which `doc` merged, each counted no further
   * than `held` (`storedHolds`). The snapshot is its writer's word, so it counts no change this
   * tab's words came from (`doc`'s own client, and a restored earlier load's): those go out again
   * with the next save. Call it only once `doc` holds all of the snapshot. Returns false,
   * recording nothing, for another clip; true, recording nothing, for an answer older than a
   * version recorded since.
   */
  recordCaughtUp(
    doc: Y.Doc,
    snapshot: Y.Snapshot,
    updates: readonly Uint8Array[],
    at: ClipVersion,
    held: Map<number, number>,
  ): boolean {
    if (at.createdAt !== this.clip) return false;
    if (this.isEarlierVersion(at)) return true;
    const others = new Map(snapshot.sv);
    for (const own of this.ownClients(doc)) others.delete(own);
    this.known = mergeHeld([this.known, { vector: others, deletes: snapshot.ds }]);
    this.prove(mergeHeld(storedHolds(updates, held)));
    this.at = at.version;
    return true;
  }

  /** The clients this tab's own words came from: its doc's, and a restored earlier load's. */
  private ownClients(doc: Y.Doc): number[] {
    return [doc.clientID, ...(this.restored ? this.restored.vector.keys() : [])];
  }

  /** The server's text is unchanged at `version` (a change to a setting moved it). */
  advance(version: number) {
    if (this.savedAt === this.at) this.savedAt = version;
    this.at = version;
  }

  /** Records nothing: no version, so a save of an emptied text can't claim one. */
  clear() {
    this.saved = null;
    this.prove(nothingHeld(), { replace: true });
    this.at = this.savedAt = 0;
    this.clip = null;
  }

  /**
   * Resets the record to the server's text as last taken or saved, empty if none, and returns it:
   * all the server is counted to hold, other devices' claims dropped, at the version it is of,
   * which may be older than the one recorded (a catch-up passed it, `recordCaughtUp`).
   */
  revert(): Y.Doc {
    const doc = (this.saved && docFromState(this.saved.state, this.saved.text)) ?? new Y.Doc();
    if (this.saved) applyStored(doc, this.saved.updates);
    this.prove(heldIn(doc), { replace: true });
    this.at = this.savedAt;
    return doc;
  }

  /** Counts what `kept`, a doc an earlier load kept, held as unsaved until a save holds it. */
  countRestored(kept: Y.Doc) {
    this.restored = heldIn(kept);
  }

  /** The doc that held a restored one was replaced: its words went with it. */
  forgetRestored() {
    this.restored = null;
  }

  /**
   * Whether `doc` deletes words the server is `known` to hold. Words typed and deleted since
   * aren't among them: an update leaves their content out. This device's own deletes,
   * `ownDeletes`, count as stored only once `proven`: another device's snapshot saying so would
   * leave the words readable in the update that holds them.
   */
  deletesStoredWords(doc: Y.Doc, ownDeletes: DeleteSet) {
    const { known, proven } = this;
    return (
      !holdsDeletes(known.deletes, deletesOf(doc), known.vector) ||
      !holdsDeletes(proven.deletes, ownDeletes, known.vector)
    );
  }

  /**
   * Whether `doc` deletes anything the server isn't `known` to have deleted, words it isn't known
   * to hold (a save still on its way carries them) included; this device's own deletes,
   * `ownDeletes`, only once `proven`.
   */
  deletesBeyondKnown(doc: Y.Doc, ownDeletes: DeleteSet) {
    const { known, proven } = this;
    return (
      !holdsDeletes(known.deletes, deletesOf(doc)) || !holdsDeletes(proven.deletes, ownDeletes)
    );
  }

  /**
   * Whether `doc` holds this device's changes, with `ownDeletes`, that the server isn't `proven`
   * to hold.
   */
  unsavedIn(doc: Y.Doc, ownDeletes: DeleteSet) {
    return (
      hasOwnChangesBeyond(doc, this.proven.vector) ||
      !holdsDeletes(this.proven.deletes, ownDeletes) ||
      this.missesRestored()
    );
  }

  /** A restored doc's changes are this device's whoever made them: proven only. */
  private missesRestored() {
    const { restored } = this;
    if (!restored) return false;
    for (const [client, clock] of restored.vector) {
      if ((this.proven.vector.get(client) ?? 0) < clock) return true;
    }
    return !holdsDeletes(this.proven.deletes, restored.deletes);
  }
}
