import * as Y from "yjs";
import { openBytes, sealBytes, type SealKey } from "#/entities/clip";
import type { ClipMessage, ServerClipMessage } from "#/shared/api";
import { fitsBroadcast } from "#/shared/config";
import { decodeCursor } from "#/shared/crdt";
import type { LocalSelection } from "#/shared/editor";
import { throttle } from "#/shared/lib";
import type { Typed } from "./clip-text.types";
import { PeerCursors } from "./peer-cursors";
import type { ClipSession } from "../session/clip-session";

/** How soon typing, or a caret moved, after a pause goes out. */
export const FIRST_BROADCAST_DELAY_MS = 120;

/**
 * The least time between two broadcasts of typing or of the caret: Realtime counts every message
 * sent and received, and a clip's project shares a monthly allowance.
 */
export const BROADCAST_INTERVAL_MS = 500;

/**
 * The text over the live-sync channel: sends the changes this device types, with its caret;
 * merges the changes other devices type and the saves the server announces, shows their carets, and
 * catches up from the server when it misses some.
 */
export class LiveText {
  /**
   * Changes typed here and not sent yet, each with the doc and key it was typed under: one typed
   * into a doc since replaced, or under another key, is never sent.
   */
  private unsent: (Typed & { key: CryptoKey | null })[] = [];
  private readonly typing = throttle(() => void this.broadcastTyping());
  // When the last typing or caret broadcast went out, in ms.
  private lastBroadcastAt = -Infinity;
  /**
   * This device's caret in the doc shown, encoded; null while the editor isn't focused, undefined
   * before it reports one in this doc.
   */
  private ownCursor: Uint8Array<ArrayBuffer> | null | undefined;
  // The caret moved, or a device joined, since the caret last went out.
  private cursorUnsent = false;
  /** The other devices' carets. */
  readonly cursors = new PeerCursors();
  // A change from another device waits for one this device missed: the next save brings it.
  private behind = false;

  constructor(private readonly session: ClipSession) {
    session.state.doc.onTyped((typed) => {
      const { channel, state } = this.session;
      if (channel.othersListening) this.unsent.push({ ...typed, key: state.key });
    });
    // Carets point into the doc they were taken in, so none outlives it.
    session.state.doc.editor.subscribe(() => {
      this.ownCursor = undefined;
      this.cursorUnsent = false;
      this.cursors.clear();
      this.askForCursors();
    });
    // Carets that arrived while it grew from no seed pointed into none it held.
    session.state.doc.onSeeded(() => this.askForCursors());
  }

  /** This device typed: the other devices see it shortly. */
  typed() {
    if (!this.session.channel.othersListening) {
      this.unsent = [];
      return;
    }
    this.scheduleBroadcast();
  }

  /** The editor's selection changed, or focus left it (null): the other devices see it shortly. */
  selectionChanged(selection: LocalSelection | null) {
    const { doc } = this.session.state;
    this.ownCursor = selection && doc.encodeCursor(selection);
    this.cursorUnsent = this.session.channel.othersListening;
    if (this.cursorUnsent) this.scheduleBroadcast();
  }

  /** Another device joined, or its text was replaced: it learns where this device's caret is. */
  sendCursorAgain() {
    if (!this.ownCursor || !this.session.channel.othersListening) return;
    this.cursorUnsent = true;
    this.scheduleBroadcast();
  }

  /**
   * Asks the other devices where their carets are, in the text shown: one that replaced this one,
   * or this device's on a channel it just joined. Sends nothing with none listening.
   */
  askForCursors() {
    const { channel, state } = this.session;
    const inText = state.doc.root !== undefined;
    if (inText && channel.othersListening && this.isChannelTrusted()) {
      channel.send({ event: "cursors-wanted", payload: {} });
    }
  }

  private scheduleBroadcast() {
    const nextAllowed = this.lastBroadcastAt + BROADCAST_INTERVAL_MS - Date.now();
    this.typing.schedule(Math.max(FIRST_BROADCAST_DELAY_MS, nextAllowed));
  }

  /** Cancels the broadcast scheduled; the changes it would have sent wait for a later one. */
  cancelBroadcast() {
    this.typing.cancel();
  }

  /** Takes a message from another device, or the server, on the channel. */
  async receive(msg: ClipMessage) {
    const { session } = this;
    const { state, loader } = session;
    // A caret changes nothing on the server, so on an untrusted channel it prompts nothing.
    if (msg.event === "cursor") {
      if (this.isChannelTrusted() && msg.payload.encrypted === !!state.key) {
        await this.receiveCursor(msg.payload.from, msg.payload.cursor, msg.payload.root);
      }
      return;
    }
    if (msg.event === "cursors-wanted") {
      if (this.isChannelTrusted()) this.sendCursorAgain();
      return;
    }
    // No load shows an entry, and sending one moves no version: read apart, and merged.
    if (msg.event === "entries-changed") {
      void session.entries.readAndMerge();
      return;
    }
    // An untrusted channel's messages only prompt a refetch: the API decides what this tab sees.
    if (!this.isChannelTrusted()) {
      // Only the refetch says whether the clip is gone; the hint only picks the message's wording.
      if (msg.event === "deleted" && msg.payload.revealed) loader.noteRevealed();
      void loader.reload();
      return;
    }
    if (msg.event === "deleted") {
      session.end((m) => m.clip.ended.deletedElsewhere);
      return;
    }
    if (msg.event === "changed") {
      void loader.reload();
      return;
    }
    const { key } = state;
    // Under another key, or none: what it says is unreadable here, so the server says it.
    if (msg.payload.encrypted !== !!key) {
      if (msg.event === "saved") void loader.reload();
      return;
    }
    if (msg.event === "update") {
      const { update, root, from, cursor } = msg.payload;
      await this.receiveUpdate(update, root);
      if (from !== undefined && cursor !== undefined) await this.receiveCursor(from, cursor, root);
    } else {
      await this.receiveSaved(msg.payload);
    }
  }

  /** Merges a change another device typed, if it grew from the same seed as the text here. */
  private async receiveUpdate(sealed: string, root: number) {
    const { doc, heldKey } = this.session.state;
    if (root !== doc.root) return;
    const update = await openBytes(heldKey, "doc", sealed).catch(() => null);
    if (!update || root !== doc.root) return;
    if (!doc.applyRemote(update)) this.behind = true;
  }

  /** Shows where device `from`'s caret is, if its text grew from the same seed as this one. */
  private async receiveCursor(from: string, sealed: string | null, root: number) {
    const { doc, heldKey } = this.session.state;
    if (root !== doc.root) return;
    if (sealed === null) return this.cursors.set(from, null);
    const bytes = await openBytes(heldKey, "cursor", sealed).catch(() => null);
    const cursor = bytes && decodeCursor(bytes);
    if (cursor && root === doc.root) this.cursors.set(from, cursor);
  }

  /**
   * The server says a save of the clip committed: merges what it stored (an append's update, at the
   * version right after this text's) or takes it as held (a whole save whose snapshot this text
   * holds), moving the text, and the clip shown when it was at the version before, to it; else
   * fetches it. A save no newer than this text changes nothing, unless a change from another
   * device waits on one this device missed (`behind`): the clip is fetched then.
   */
  private async receiveSaved(saved: Extract<ServerClipMessage, { event: "saved" }>["payload"]) {
    const { state, loader } = this.session;
    const { doc, heldKey } = state;
    const at = { version: saved.version, createdAt: saved.createdAt };
    const sameClip = saved.createdAt === doc.createdAt;
    if (sameClip && saved.version <= doc.version && !this.behind) return;
    const caughtUp = sameClip && !this.behind && (await this.takeAnnounced(saved, at, heldKey));
    if (caughtUp) {
      // Nothing else was written in between, so the clip's settings are at it too.
      state.advanceIfNextVersion(at);
      return;
    }
    this.behind = false;
    void loader.reload();
  }

  /** Takes what an announced save stored into the text; resolves whether the text is at `at`. */
  private async takeAnnounced(
    saved: Extract<ServerClipMessage, { event: "saved" }>["payload"],
    at: { version: number; createdAt: string },
    under: SealKey | null,
  ): Promise<boolean> {
    const { state } = this.session;
    // Opened under the key it was sealed with: only the doc it was heard for may take it.
    const { generation } = state.doc;
    if (saved.update !== undefined) {
      const update = await openBytes(under, "doc", saved.update).catch(() => null);
      return update !== null && state.doc.mergeAnnouncedUpdate(update, at, generation);
    }
    if (saved.snapshot === undefined) return false;
    const snapshot = await openBytes(under, "snapshot", saved.snapshot)
      .then((bytes) => Y.decodeSnapshotV2(bytes))
      .catch(() => null);
    return snapshot !== null && state.doc.adoptSaved(at, snapshot, generation);
  }

  /**
   * Whether only devices allowed the text can be on the channel, so text may go over it and its
   * messages be shown: the channel joined is the clip's as the server holds it, which isn't
   * burn-after-read, nor is as the server last told the tab, nor may a change of the tab's still
   * make it so (`TabBurn.isOrMayBecomeBurn`). The free name's is open to anyone with the link, and
   * one granted for another clip (deleted, or made since the load) or setting is not this one's.
   * Its key isn't compared: another key closes the channel at once (`useClipChannel`).
   */
  private isChannelTrusted() {
    const { state, inTab } = this.session;
    const { clip } = state;
    const { joinedFor } = this.session.channel;
    if (clip === null || clip.burnAfterRead || !joinedFor) return false;
    if (inTab.burn.isOrMayBecomeBurn(clip.createdAt)) return false;
    return joinedFor.createdAt === clip.createdAt && joinedFor.burnAfterRead === false;
  }

  /**
   * Sends the changes typed since the last broadcast, so the other devices merge them now, with
   * this device's caret when it moved.
   */
  private async broadcastTyping() {
    const { state, channel } = this.session;
    const { doc, key, keyId, clip, heldKey } = state;
    const unsent = this.unsent
      .filter((typed) => typed.generation === doc.generation && typed.key === key)
      .map((typed) => typed.update);
    this.unsent = [];
    const ownCursor = this.cursorUnsent ? this.ownCursor : undefined;
    this.cursorUnsent = false;
    const root = doc.root;
    // Kept back (`keptBack`), they are dropped, the caret too: the next save carries this text,
    // or says why it can't.
    const mayLeave = clip !== null && state.encryption.keptBack(key, keyId) === null;
    if (root === undefined || !this.isChannelTrusted() || !mayLeave) return;
    // Before it is sealed: what is typed meanwhile waits the whole interval from here.
    this.lastBroadcastAt = Date.now();
    const encrypted = !!key;
    const from = channel.presenceKey;
    const cursor = ownCursor ? await sealBytes(heldKey, "cursor", ownCursor) : ownCursor;
    const update = unsent.length
      ? await sealBytes(heldKey, "doc", Uint8Array.from(Y.mergeUpdatesV2(unsent)))
      : undefined;
    if (update !== undefined && fitsBroadcast(update)) {
      const withCursor = cursor ? { from, cursor } : {};
      channel.send({ event: "update", payload: { update, root, encrypted, ...withCursor } });
      if (cursor) return;
    }
    if (cursor === undefined) return;
    channel.send({ event: "cursor", payload: { from, cursor, root, encrypted } });
  }
}
