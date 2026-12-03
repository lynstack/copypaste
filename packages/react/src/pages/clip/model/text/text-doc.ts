import * as Y from "yjs";
import { encodeCursor, replaceText, rootOf, seedDoc, textOf, type DeleteSet } from "#/shared/crdt";
import type { EditorText, LocalSelection, TextSource } from "#/shared/editor";
import type { Incoming, Typed } from "./clip-text.types";

/**
 * Origin of the changes that came from the server or another device. Every other change is this
 * device's, and goes to the other devices (`onTyped`): typed into the editor, undone or redone
 * there, set by the page (`SET`), removed by a save (`SAVE_REMOVED`), or restored (`RESTORED`).
 */
export const ELSEWHERE = "elsewhere";
/** Origin of text the page sets, out of the editor's undo: `edit`, and a merge made as text. */
export const SET = "set";
/**
 * Origin of what a whole save removes from the doc just before it is sent (`ClipText.toSave`):
 * sent with that save, so it schedules none of its own. Should that save fail, the next takes
 * it: autosave's retry, or `saveIfUnsaved` where a caller outside autosave sent it.
 */
export const SAVE_REMOVED = "save-removed";
/** Origin of a doc an earlier load of this tab kept, merged back: this device's own text. */
export const RESTORED = "restored";

/** Whether a change by `origin` is this device's, not merged from elsewhere. */
const isOwn = (origin: unknown) => origin !== ELSEWHERE;

/**
 * The clip's text on this device as a Yjs doc: the editor edits it, other devices' changes merge
 * into it, and this device's own changes are told apart. `ClipText` adds what the server holds.
 */
export class TextDoc {
  protected doc = new Y.Doc();
  private bound: EditorText = this.bind();
  /**
   * The doc without this device's unsaved changes: what the server and the other devices sent,
   * and this device's changes once a save holds them.
   */
  protected shared = new Y.Doc();
  private shown = "";
  // What this device deleted in the doc; a deletion inserts nothing, so its vector misses it.
  protected ownDeletes: DeleteSet = Y.createDeleteSet();
  private readonly typedListeners = new Set<(typed: Typed) => void>();
  private readonly replacedListeners = new Set<() => void>();
  private readonly seededListeners = new Set<() => void>();
  /**
   * Counts the docs this text has been held in: changes typed into one that was since replaced
   * (another seed, a revert, a lock) must never reach the doc that replaced it.
   */
  generation = 0;

  /** `onTextChange` runs whenever the text on screen changes. */
  constructor(private readonly onTextChange: () => void) {
    this.watch();
  }

  /**
   * The doc's text for an editor to edit, with the undo history of this device's edits; the
   * editor follows each doc that replaces this one.
   */
  readonly editor: TextSource = {
    get: () => this.bound,
    subscribe: (onReplaced) => {
      this.replacedListeners.add(onReplaced);
      return () => void this.replacedListeners.delete(onReplaced);
    },
  };

  /** Calls `listener` with each change this device makes, for the other devices. */
  onTyped(listener: (typed: Typed) => void) {
    this.typedListeners.add(listener);
    return () => void this.typedListeners.delete(listener);
  }

  /**
   * Calls `listener` when the doc, grown from no seed, takes one without being replaced: the
   * server's text loaded into text typed on an unused name, or into a locked clip's empty doc.
   */
  onSeeded(listener: () => void) {
    this.seededListeners.add(listener);
    return () => void this.seededListeners.delete(listener);
  }

  /** The text on screen. */
  get text() {
    return this.shown;
  }

  /**
   * The text without this device's unsaved changes: what they were typed over. Null while changes
   * from elsewhere wait there on changes it lacks, as on this device's unsaved text: the text
   * would leave them out, and a merge against it would make them again.
   */
  get sharedText(): string | null {
    const { pendingStructs, pendingDs } = this.shared.store;
    if (pendingStructs || pendingDs) return null;
    return textOf(this.shared).toString();
  }

  /** The seed this text grew from; undefined until it is loaded or started. */
  get root() {
    return rootOf(this.doc);
  }

  /** `selection`, offsets into the text shown, as positions that stay beside its characters. */
  encodeCursor(selection: LocalSelection) {
    return encodeCursor(this.doc, selection.anchor, selection.head);
  }

  /** Sets the text to `value` as an edit of this device's, kept out of the editor's undo. */
  edit(value: string) {
    replaceText(this.doc, value, SET);
  }

  /**
   * Roots a text not loaded from the server in the empty start every device on an unused name
   * shares, so their text merges once one of them creates the clip. Text typed already stays.
   */
  startNew() {
    if (this.root !== undefined) return;
    const seed = seedDoc("", "");
    Y.applyUpdateV2(this.doc, Y.encodeStateAsUpdateV2(seed), ELSEWHERE);
    seed.destroy();
  }

  /**
   * Whether `incoming` merges into the text here: grown from the same seed, or from none yet.
   * Otherwise taking it replaces this text, and this device's unsaved text with it.
   */
  fits(incoming: Incoming) {
    const root = this.root;
    return root === undefined || root === rootOf(incoming.doc);
  }

  /**
   * Merges changes another device typed. Returns false when some of them can't apply yet,
   * waiting for changes this doc never got, or the update doesn't decode: the server's state
   * brings them.
   */
  applyRemote(update: Uint8Array): boolean {
    const before = this.waiting();
    try {
      Y.applyUpdateV2(this.doc, update, ELSEWHERE);
    } catch {
      return false;
    }
    // Changes left waiting by an earlier update (one never saved) don't make this one missed.
    const after = this.waiting();
    return [...after].every((change) => before.has(change));
  }

  /** What this doc's changes that can't apply yet wait for: a client's clock, or deletes. */
  private waiting(): Set<string> {
    const { pendingStructs, pendingDs } = this.doc.store;
    const waiting = new Set<string>();
    for (const [client, clock] of pendingStructs?.missing ?? []) waiting.add(`${client}:${clock}`);
    if (pendingDs) waiting.add(`deletes:${pendingDs.join(",")}`);
    return waiting;
  }

  protected replace(doc: Y.Doc) {
    this.bound.undoManager.destroy();
    this.doc.destroy();
    this.doc = doc;
    this.shared.destroy();
    this.shared = new Y.Doc();
    Y.applyUpdateV2(this.shared, Y.encodeStateAsUpdateV2(doc));
    this.ownDeletes = Y.createDeleteSet();
    this.bound = this.bind();
    this.generation++;
    for (const listener of this.replacedListeners) listener();
    this.watch();
  }

  /** The editor's view of the doc; its undo tracks only the editor's own edits. */
  private bind(): EditorText {
    const text = textOf(this.doc);
    return { text, undoManager: new Y.UndoManager(text, { trackedOrigins: new Set() }) };
  }

  private watch() {
    const { doc } = this;
    doc.on("updateV2", (update: Uint8Array, origin: unknown) => {
      if (!isOwn(origin)) {
        Y.applyUpdateV2(this.shared, update);
        return;
      }
      const typed = { update, generation: this.generation, heldBySave: origin === SAVE_REMOVED };
      for (const listener of this.typedListeners) listener(typed);
    });
    doc.on("afterTransaction", (tr: Y.Transaction) => {
      if (!isOwn(tr.origin) || tr.deleteSet.clients.size === 0) return;
      this.ownDeletes = Y.mergeDeleteSets([this.ownDeletes, tr.deleteSet]);
    });
    let seeded = rootOf(doc) !== undefined;
    doc.on("afterTransaction", () => {
      if (seeded || rootOf(doc) === undefined) return;
      seeded = true;
      for (const listener of this.seededListeners) listener();
    });
    textOf(doc).observe(() => this.show());
    this.show();
  }

  private show() {
    const text = textOf(this.doc).toString();
    if (text === this.shown) return;
    this.shown = text;
    this.onTextChange();
  }
}
