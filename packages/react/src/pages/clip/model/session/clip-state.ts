import type { ClipFile, ClipPayload, ClipSaveResponse, HeldClip } from "#/shared/api";
import type { HeldKey } from "#/shared/crypto";
import type { Message } from "#/shared/i18n";
import { serialQueue } from "#/shared/lib";
import type { Notice } from "#/shared/ui";
import type { ClipFields, ClipSnapshot, Phase } from "./clip-state.types";
import { EncryptionChanges, type ClipShown } from "./encryption-changes";
import { compareClipVersions, isNextVersion, type ClipVersion } from "../../lib/clip-order";
import type { SaveState } from "../text/autosave";
import { ClipText } from "../text/clip-text";
import type { Rescued } from "../text/rescued";

/** A clip's text as stored: its content, its state, the updates beyond it, and their version. */
type StoredText = Pick<ClipPayload, "content" | "state" | "updates" | "version">;
/** The key a clip's stored text is sealed under, by its key id and slots, or none. */
type StoredEncryption = Pick<ClipPayload, "encrypted" | "keyId" | "keySlots">;

/** The fields `showTabWrites` takes from the tab. */
const TAB_WRITES_SHOWN = ["burnGuess", "expiryGuess", "stuckWrite", "burnForNewClip"] as const;
type TabWritesShown = (typeof TAB_WRITES_SHOWN)[number];

/** The phases that show the clip's text to type in: loaded, or not created yet. */
const SHOWS_TEXT: Record<Phase["kind"], boolean> = {
  loading: false,
  new: true,
  sealed: false,
  locked: false,
  ready: true,
  gone: false,
  error: false,
};

/**
 * `clip` as the tab's expiry and burn-after-read changes in flight for it will make it: those
 * chosen for another clip under the name are not drawn over it. `clip` itself when none is.
 */
function withGuesses(clip: ClipPayload, { expiryGuess, burnGuess }: ClipFields): ClipPayload {
  const expiry = expiryGuess?.createdAt === clip.createdAt ? expiryGuess : null;
  const burn = burnGuess?.createdAt === clip.createdAt ? burnGuess : null;
  if (!expiry && !burn) return clip;
  return {
    ...clip,
    ...(expiry && { expiresAt: expiry.expiresAt }),
    ...(burn && { burnAfterRead: burn.value }),
  };
}

/**
 * The clip page's state, outside React: async work reads it after an `await` as it is now, and
 * the page subscribes to it.
 */
export class ClipState {
  readonly doc = new ClipText(() => this.changed());
  /**
   * Runs the session's changes of state one at a time (saves and their responses, loads applied,
   * setting and encryption changes, reveals), so none is applied between another's read and
   * write.
   */
  readonly serialize = serialQueue();
  /** The tab's encryption changes, and what they let this session store or send. */
  readonly encryption: EncryptionChanges;

  private fields: ClipFields = {
    phase: { kind: "loading" },
    clip: null,
    files: [],
    held: null,
    keyRemembered: false,
    burnedAt: null,
    ended: null,
    rescued: null,
    awaitingSave: null,
    lockedDraft: false,
    changingKey: null,
    burnForNewClip: false,
    expiryGuess: null,
    burnGuess: null,
    stuckWrite: null,
    notices: [],
    saveState: "idle",
    loadedAt: null,
  };
  // The version `clip`'s text is of: responses that bring no text move the clip's past it.
  private storedVersion = 0;
  // The key `clip`'s text is sealed under: responses that bring no text may name a newer one.
  private storedEncryption: StoredEncryption | null = null;
  private snapshot: ClipSnapshot | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly keyListeners = new Set<() => void>();
  private readonly takenListeners = new Set<(clip: ClipPayload) => void>();

  constructor(slug: string) {
    this.encryption = new EncryptionChanges(this, slug);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = (): ClipSnapshot => {
    if (this.snapshot) return this.snapshot;
    const f = this.fields;
    const burned = f.burnedAt !== null;
    const readOnly = burned || f.ended !== null;
    this.snapshot = {
      ...f,
      clip: f.clip && withGuesses(f.clip, f),
      serverClip: f.clip,
      text: this.doc.text,
      burned,
      readOnly,
      editing: !readOnly && SHOWS_TEXT[f.phase.kind],
    };
    return this.snapshot;
  };

  get phase() {
    return this.fields.phase;
  }
  /** Whether the phase shows the text (`SHOWS_TEXT`); `readOnly` says if it can be typed in. */
  get textShown() {
    return SHOWS_TEXT[this.fields.phase.kind];
  }
  /** Whether the text is shown and the session not ended, so saves may still write it. */
  get textWritable() {
    return this.textShown && !this.ended;
  }
  /** The clip as the server last told this tab, without a setting change still in flight. */
  get clip() {
    return this.fields.clip;
  }
  /**
   * Whether the page shows a clip the name holds: whole (`clip`), or locked on one whose locked
   * form is all the server told this tab of it. False while it waits on a free name, or loads.
   */
  get showsClip() {
    return this.clipAsShown !== null;
  }

  /**
   * The clip the page shows, by its identity, version and key: locked, the one it is locked on,
   * the newest the server told this tab of, whole or as its locked form; else the whole clip
   * (`clip`). Null while none shows.
   */
  get clipAsShown(): ClipShown | null {
    const { clip, phase } = this.fields;
    if (phase.kind !== "locked") return clip;
    const { createdAt, version, keyId } = phase.on;
    return { createdAt, version, encrypted: true, keyId };
  }
  /** The expiry the page shows: a pending change's for the clip shown, or the server's. */
  get expiryShown() {
    const { clip } = this.fields;
    return clip && withGuesses(clip, this.fields).expiresAt;
  }
  get files() {
    return this.fields.files;
  }
  /** The content key of the key this session holds; null: none. */
  get key() {
    return this.fields.held?.key ?? null;
  }
  get keyId() {
    return this.fields.held?.keyId ?? null;
  }
  get ended() {
    return this.fields.ended;
  }
  get rescued() {
    return this.fields.rescued;
  }
  get awaitingSave() {
    return this.fields.awaitingSave;
  }
  get readOnly() {
    return this.getSnapshot().readOnly;
  }

  setPhase(phase: Phase) {
    this.set({ phase });
  }

  /**
   * Takes the key text is sealed under. A change tells `onKeyChanged`'s listeners: the tab holds
   * the new key and forgets this session's old one, the device forgets a key it kept, and kept
   * drafts open and are sealed under the new key.
   */
  setKey(held: HeldKey | null) {
    this.setKeyAnd(held, {});
  }

  /** The clip's key the session holds, as `setKey` took it; null when it holds none. */
  get heldKey(): HeldKey | null {
    return this.fields.held;
  }

  /**
   * Takes `held`, under which another session in this tab encrypted the clip, with the encryption
   * it gave the clip, at once: the load that brings the clip's text under it comes later.
   */
  takeTabEncryption(held: HeldKey) {
    const { clip } = this.fields;
    const keyed = { encrypted: true, keyId: held.keyId, keySlots: [...held.slots] };
    this.setKeyAnd(held, { clip: clip && { ...clip, ...keyed } });
  }

  private setKeyAnd(held: HeldKey | null, patch: Partial<ClipFields>) {
    const changed = held?.key !== this.key || (held?.keyId ?? null) !== this.keyId;
    this.set({ ...patch, held });
    if (changed) for (const listener of this.keyListeners) listener();
  }

  /** Calls `listener` after each change of the key or its key id. */
  onKeyChanged(listener: () => void) {
    this.keyListeners.add(listener);
  }

  /**
   * Calls `listener` with each clip `takeWholeClip` takes, a load's or a response's. The one way
   * to act on every clip the session learns of: a taker never calls what follows from it itself.
   */
  onClipTaken(listener: (clip: ClipPayload) => void) {
    this.takenListeners.add(listener);
  }

  setKeyRemembered(keyRemembered: boolean) {
    this.set({ keyRemembered });
  }

  /**
   * The clip's text as this tab last loaded or saved it whole, as the server sends it, at the
   * version it is of. Appends, setting changes and other devices' saves move the clip's version
   * past it without changing it; the doc holds the rest.
   */
  private storedText(): StoredText {
    const { clip } = this.fields;
    return clip
      ? {
          content: clip.content,
          state: clip.state,
          updates: clip.updates,
          version: this.storedVersion,
        }
      : { content: "", state: null, updates: [], version: 0 };
  }

  /**
   * The clip as this tab holds all of it, for a GET to respond 304 while it is still so: its text
   * shown here, merged up to the version its settings and files are of, both from the server's
   * responses. Null when they part (a response without text moved the clip on), so the GET
   * loads it whole.
   */
  get heldForEtag(): HeldClip | null {
    const { clip, phase } = this.fields;
    if (!clip || phase.kind !== "ready") return null;
    const { doc } = this;
    if (doc.createdAt !== clip.createdAt || doc.version !== clip.version) return null;
    return { createdAt: clip.createdAt, version: clip.version, isOwner: clip.isOwner };
  }

  /**
   * Moves the text, and the clip shown, to `at` where each is at the version just before it:
   * nothing else was written in between. Called when a change of this tab's that brings no text
   * (a setting, a file) moved the clip to `at`, and when the text took an announced save of
   * another device at `at` (`LiveText.receiveSaved`), which moved the text already. Run it in the
   * session's queue, so no save's response is applied between.
   */
  advanceIfNextVersion(at: ClipVersion) {
    const { doc } = this;
    if (isNextVersion(at, doc)) doc.advance(at.version);
    const { clip } = this.fields;
    if (clip && isNextVersion(at, clip)) this.patchClip({ version: at.version });
  }

  /** The clip at its stored text's version and key, to open that text from (an unlock). */
  storedClip(): ClipPayload | null {
    const { clip } = this.fields;
    return clip && { ...clip, ...this.storedEncryption, version: this.storedVersion };
  }

  /**
   * Replaces the whole clip with `clip`, as fetched or created, and tells `onClipTaken`'s
   * listeners, which may send a write: the session settles the tab's burn-after-read choice on
   * each clip taken (`ClipActions.settleBurnChoice`). What it replaces: the clip's text, settings
   * and files, the version and key its stored text is of, and the slots of the key the session
   * holds, when it is the clip's (another device may have added or dropped one).
   */
  takeWholeClip(clip: ClipPayload) {
    this.storedVersion = clip.version;
    const { encrypted, keyId, keySlots } = clip;
    this.storedEncryption = { encrypted, keyId, keySlots };
    const { held } = this.fields;
    const sameKey = held !== null && encrypted && held.keyId === keyId;
    this.set({
      clip,
      files: clip.files,
      ...(sameKey ? { held: { ...held, slots: keySlots } } : {}),
    });
    for (const listener of this.takenListeners) listener(clip);
  }

  /**
   * Applies the response to a save of the whole text, `sent` as stored (sealed for an encrypted
   * clip), which it doesn't echo. A response older than the clip shown (a newer version was
   * fetched while the save was in flight) changes nothing; returns whether it applied.
   */
  applySaved(res: ClipSaveResponse, sent: Pick<StoredText, "content" | "state">): boolean {
    return this.applyAnswer(res, { ...sent, updates: [], version: res.clip.version });
  }

  /**
   * Applies the response to a change that stores no whole text: a setting, or an append, whose
   * update the doc holds. The stored text keeps its version and its key, which the response may
   * name a newer one of after a key change elsewhere. Returns whether it applied, as `applySaved`.
   */
  applyWithoutText(res: Extract<ClipSaveResponse, { created: false }>): boolean {
    const encryption = this.storedEncryption;
    if (!this.applyAnswer(res, this.storedText())) return false;
    this.storedEncryption = encryption;
    return true;
  }

  private applyAnswer(res: ClipSaveResponse, text: StoredText): boolean {
    if (this.isOlderThanShown(res.clip)) return false;
    if (res.created) {
      this.takeWholeClip(res.clip);
      return true;
    }
    const { version, ...stored } = text;
    this.takeWholeClip({ ...res.clip, ...stored });
    this.storedVersion = version;
    return true;
  }

  /**
   * Whether `clip`, fetched or in a response, is older than the clip shown (`clipAsShown`): an
   * earlier version of it, or a clip under the name from before the one shown was created
   * (deleted since).
   */
  isOlderThanShown(clip: ClipVersion): boolean {
    const shown = this.clipAsShown;
    return shown !== null && compareClipVersions(clip, shown) === "older";
  }

  /** Updates clip metadata without touching the file list (uploads may be appending to it). */
  patchClip(patch: Partial<ClipPayload>) {
    const { clip } = this.fields;
    if (clip) this.set({ clip: { ...clip, ...patch } });
  }

  updateFiles(update: (files: ClipFile[]) => ClipFile[]) {
    this.set({ files: update(this.fields.files) });
  }

  get changingKey() {
    return this.fields.changingKey;
  }

  setChangingKey(changingKey: ClipFields["changingKey"]) {
    this.set({ changingKey });
  }

  /**
   * Shows the tab's writes in flight: its newest burn-after-read (`TabBurn.newest`) and expiry
   * (`ClipInTab.expiry`) changes, each drawn over the clip it was chosen for, null while none is,
   * the kind of its oldest write that can't reach the server yet (`ClipInTab.stuckWrite`), and the
   * burn-after-read chosen for a clip the tab has yet to create (`TabBurn.forNewClip`).
   */
  showTabWrites(shown: Pick<ClipFields, TabWritesShown>) {
    const f = this.fields;
    // A change is the same object for as long as the outbox holds it.
    const changed = TAB_WRITES_SHOWN.some((key) => shown[key] !== f[key]);
    if (changed) this.set(shown);
  }

  setBurnedAt(burnedAt: number) {
    this.set({ burnedAt });
  }

  setEnded(ended: Message) {
    this.set({ ended });
  }

  setRescued(update: Rescued | null | ((shown: Rescued | null) => Rescued | null)) {
    this.set({ rescued: typeof update === "function" ? update(this.fields.rescued) : update });
  }

  setAwaitingSave(awaitingSave: Rescued | null) {
    if (awaitingSave !== this.fields.awaitingSave) this.set({ awaitingSave });
  }

  setLockedDraft(lockedDraft: boolean) {
    if (lockedDraft !== this.fields.lockedDraft) this.set({ lockedDraft });
  }

  /** The server answered a load of the clip now (found it, unchanged, changed or gone). */
  noteLoaded() {
    this.set({ loadedAt: Date.now() });
  }

  setSaveState(saveState: SaveState) {
    if (saveState !== this.fields.saveState) this.set({ saveState });
  }

  /** Has the page show `text` as a toast (an error until closed). */
  notify(text: Message, tone: Notice["tone"] = "error") {
    const notice = { id: Date.now() + Math.random(), tone, text };
    this.set({ notices: [...this.fields.notices, notice] });
  }

  /** The page shows the notice `id` now: there is nothing left to show of it. */
  noticeShown = (id: number) => {
    this.set({ notices: this.fields.notices.filter((n) => n.id !== id) });
  };

  private set(patch: Partial<ClipFields>) {
    this.fields = { ...this.fields, ...patch };
    this.changed();
  }

  private changed() {
    this.snapshot = null;
    for (const listener of this.listeners) listener();
  }
}
