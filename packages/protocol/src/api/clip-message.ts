import { BROADCAST_MAX_BYTES, MAX_SEALED_CURSOR_BYTES } from "@copypaste/core/limits";
import * as v from "valibot";
import { base64, SavedSnapshot } from "./clip-fields.ts";

const SavedVersion = { encrypted: v.boolean(), version: v.pipe(v.number(), v.safeInteger()) };

/** The seed the sender's text grew from (`rootOf`): only a text from the same seed reads it. */
const Root = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(0xffffffff));

/**
 * A sender's caret and selection, as `encodeCursor` encodes them, sealed like the clip's content.
 */
const SealedCursor = base64("cursor", MAX_SEALED_CURSOR_BYTES);

/**
 * Who sent a cursor: its presence key on the channel. Any device may claim any key, which only
 * moves the caret shown under that device's name.
 */
const From = v.pipe(v.string(), v.minLength(1), v.maxLength(64));

/** Messages exchanged on a clip channel, from any device on it: checked before they are trusted. */
const ClipMessage = v.variant("event", [
  /**
   * Changes a device typed, as a Yjs update (V2), base64 and encrypted like the clip's content,
   * with its caret after them when it moved (`cursor`, from `from`).
   */
  v.object({
    event: v.literal("update"),
    payload: v.object({
      update: v.string(),
      root: Root,
      encrypted: v.boolean(),
      from: v.optional(From),
      cursor: v.optional(SealedCursor),
    }),
  }),
  /** A device's caret moved without typing; null: it left the text. */
  v.object({
    event: v.literal("cursor"),
    payload: v.object({
      from: From,
      cursor: v.nullable(SealedCursor),
      root: Root,
      encrypted: v.boolean(),
    }),
  }),
  /** A device's text was replaced, dropping the carets it showed: the others send theirs again. */
  v.object({
    event: v.literal("cursors-wanted"),
    payload: v.pipe(
      v.unknown(),
      v.transform((): Record<string, never> => ({})),
    ),
  }),
  /**
   * A save of the clip made at `createdAt` committed at `version`, as the server saw it. An append
   * brings the update it stored (`update`, sealed like the content); a save of the whole text the
   * snapshot its device sent with it (`snapshot`, as `SaveClipFields.snapshot`). Either is left
   * out when too large to send, and both on a clip whose text not everyone may read.
   */
  v.object({
    event: v.literal("saved"),
    payload: v.object({
      createdAt: v.string(),
      update: v.optional(base64("update", BROADCAST_MAX_BYTES)),
      snapshot: v.optional(SavedSnapshot),
      ...SavedVersion,
    }),
  }),
  /** Something other than the text changed (files, expiry, burn, encryption): refetch. */
  v.object({
    event: v.literal("changed"),
    payload: v.pipe(
      v.unknown(),
      v.transform((): Record<string, never> => ({})),
    ),
  }),
  /**
   * The entries write-only links' holders sent into the clip changed: one was sent, or a device
   * merged or dropped some. A device that may edit the clip fetches them (`GET /api/clip/entries`).
   */
  v.object({
    event: v.literal("entries-changed"),
    payload: v.pipe(
      v.unknown(),
      v.transform((): Record<string, never> => ({})),
    ),
  }),
  /**
   * `revealed`: the deletion was a reader revealing the burn-after-read clip, which the page words
   * as such; absent for any other deletion.
   */
  v.object({
    event: v.literal("deleted"),
    payload: v.pipe(
      v.unknown(),
      v.transform((p): { revealed?: true } =>
        v.is(v.object({ revealed: v.literal(true) }), p) ? { revealed: true } : {},
      ),
    ),
  }),
]);
export type ClipMessage = v.InferOutput<typeof ClipMessage>;

/**
 * Who sends each kind of message: devices, on the clip's channel, or the server alone, on its
 * events channel, which no device may send to (the Realtime policies on `realtime.messages`). A
 * device listens for each kind only where its sender sends it, so no device can forge the
 * server's.
 */
const SENDERS = {
  update: "peer",
  cursor: "peer",
  "cursors-wanted": "peer",
  saved: "server",
  changed: "server",
  "entries-changed": "server",
  deleted: "server",
} as const satisfies Record<ClipMessage["event"], "peer" | "server">;
type Senders = typeof SENDERS;
type ServerEvent = { [E in keyof Senders]: Senders[E] extends "server" ? E : never }[keyof Senders];

const eventsOf = (sender: "peer" | "server") =>
  ClipMessage.options
    .map((option) => option.entries.event.literal)
    .filter((event) => SENDERS[event] === sender);

/** The messages a device listens for on the clip's channel, from the other devices. */
export const PEER_EVENTS: readonly ClipMessage["event"][] = eventsOf("peer");

/** The messages a device listens for on the clip's events channel, from the server. */
export const SERVER_EVENTS: readonly ClipMessage["event"][] = eventsOf("server");

/** A message only the server sends. */
export type ServerClipMessage = Extract<ClipMessage, { event: ServerEvent }>;

/** Checks a message heard on a clip's channels, from a device or the server; null if malformed. */
export function parseClipMessage(
  event: ClipMessage["event"],
  payload: unknown,
): ClipMessage | null {
  const result = v.safeParse(ClipMessage, { event, payload });
  return result.success ? result.output : null;
}

/**
 * What a device proving none of an encrypted clip's key hears of a server's message, on the clip's
 * notice channel: that it was saved at a version, changed, sent into or deleted, and nothing its
 * locked form
 * withholds: no ciphertext (a save's update or snapshot), nothing of burning (a reveal's
 * `revealed`).
 */
export function noticeOf(message: ServerClipMessage): ServerClipMessage {
  switch (message.event) {
    case "saved": {
      const { createdAt, version, encrypted } = message.payload;
      return { event: "saved", payload: { createdAt, version, encrypted } };
    }
    case "changed":
    case "entries-changed":
    case "deleted":
      return { event: message.event, payload: {} };
  }
}
