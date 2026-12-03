import type * as Y from "yjs";
import type { OpenedText, TextToSeal } from "#/entities/clip";

/**
 * The clip's text as the server holds it at `version`: its stored text and CRDT state (null if
 * none), and the updates saved beyond them, decrypted.
 */
export type ServerText = OpenedText & {
  version: number;
  /** When the clip was created: which clip, of those the name has held, this text is. */
  createdAt: string;
};

/** The server's text, read into a doc, waiting to be taken. */
export type Incoming = { doc: Y.Doc; text: string; version: number; createdAt: string };

/** The text and its doc as a save sends them. */
export type TextToSave = TextToSeal & {
  /** The doc's state vector: the changes the save holds, counted. */
  vector: Uint8Array;
  /** The server version the doc had merged when this was taken: the save's base. */
  version: number;
  /** The doc it was taken from, by `ClipText.generation`. */
  generation: number;
};

/** The changes a save appends to the server's text, and the doc they were taken from. */
export type TextToAppend = {
  text: string;
  /** What the doc holds beyond what the server is known to hold, as a stored update. */
  update: Uint8Array<ArrayBuffer>;
  /** The doc's state vector and snapshot (V2), as in `TextToSave`. */
  vector: Uint8Array;
  snapshot: Uint8Array;
  /** The server version the doc had merged when this was taken. */
  version: number;
  createdAt: string | null;
  generation: number;
};

/**
 * An append that also merges entries into the text, built apart from the doc: `sent`, what the
 * doc holds beyond the server with the entries after it, and `merged`, the entries alone, which
 * the doc takes only once the server stored `sent`.
 */
export type MergingAppend = { sent: TextToAppend; merged: Uint8Array<ArrayBuffer> };

/** This device's doc with unsaved text, kept to merge into the same clip later. */
export type DraftDoc = {
  text: string;
  state: Uint8Array;
  /** When the clip it was typed on was created; null for a clip that didn't exist yet. */
  createdAt: string | null;
  /** The text its unsaved changes were typed over (`ClipText.sharedText`); null if not kept. */
  base: string | null;
};

/**
 * A change this device made, with the doc it was made in, by `ClipText.generation`;
 * `heldBySave` when a whole save made it as it went (`SAVE_REMOVED`): sent with that save, and
 * left to the next if that save doesn't commit.
 */
export type Typed = { update: Uint8Array; generation: number; heldBySave: boolean };
