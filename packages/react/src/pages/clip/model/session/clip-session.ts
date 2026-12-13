import { lockOfHeld } from "#/entities/clip";
import type { ClipMessage, ClipRef, RealtimeGrant } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { guardLeaving } from "#/shared/lib";
import { ClipActions } from "./clip-actions";
import { ClipDisplay } from "./clip-display";
import { clipInTab, type CommittedEncryption } from "./clip-in-tab";
import { ClipLoader } from "./clip-loader";
import { ClipState } from "./clip-state";
import { ExpiryCheck } from "./expiry-check";
import { KeyMemory } from "./key-memory";
import { takeRevealed } from "./reveal-sealed";
import { Autosave } from "../text/autosave";
import { DraftKeeper } from "../text/draft-keeper";
import { EntryMerger } from "../text/entry-merger";
import { LiveText } from "../text/live-text";
import { handleSaveFailure } from "../text/save-failure";
import { TextAppender } from "../text/text-appender";
import { TextSaver } from "../text/text-saver";
import { WordRescue } from "../text/word-rescue";

/** What the session needs from the live-sync channel. */
type ChannelLink = {
  /** Sends a message to the other devices; false if it couldn't. */
  send: (message: ClipMessage) => boolean;
  noteTyping: () => void;
  /** This device's key on the channel, naming its caret. */
  presenceKey: string;
  live: boolean;
  /** Live, with another device on the channel. */
  othersListening: boolean;
  /** The clip whose channels were joined (null: the free name's); undefined while none is. */
  joinedFor: RealtimeGrant["forClip"] | undefined;
};

const NO_CHANNEL: ChannelLink = {
  send: () => false,
  noteTyping: () => {},
  presenceKey: "",
  live: false,
  othersListening: false,
  joinedFor: undefined,
};

/**
 * One open clip, outside React: loads it, autosaves edits, and keeps the text in step with the
 * other devices. The page renders `state` and calls `open` and `close` as the editor mounts and
 * unmounts, which Next.js repeats when it hides a page and shows it again.
 */
export class ClipSession {
  /** What the sessions on the clip in this tab share. */
  readonly inTab = clipInTab(this.slug);
  readonly state = new ClipState(this.slug);
  readonly autosave: Autosave;
  readonly saver = new TextSaver(this);
  readonly appender = new TextAppender(this);
  readonly entries = new EntryMerger(this);
  readonly live = new LiveText(this);
  readonly loader = new ClipLoader(this);
  readonly display = new ClipDisplay(this);
  readonly expiry = new ExpiryCheck(this);
  readonly words = new WordRescue(this);
  readonly keys = new KeyMemory(this);
  readonly actions = new ClipActions(this);
  readonly drafts = new DraftKeeper(this);
  private link: ChannelLink = NO_CHANNEL;
  private releaseGuard: (() => void) | null = null;
  private leaveTab: (() => void) | null = null;

  constructor(
    readonly slug: string,
    /**
     * Shows the clip `name` in this clip's place, from its link (`clipAddressPath`), carrying a
     * secret link's `secret` (null: none).
     */
    readonly showClip: (name: string, secret: string | null) => void,
    /** The secret the page's link carries after the name (`#name.k1<secret>`); null: none. */
    linkSecret: string | null = null,
  ) {
    this.keys.link.follow(linkSecret);
    this.autosave = new Autosave({
      save: (opts) => this.saver.save(opts),
      saveAlongside: () => this.saver.saveAlongside(),
      onError: (err) => handleSaveFailure(this, err),
      onState: (s) => this.state.setSaveState(s),
    });
    // After `live`'s own listener, which keeps the change for the broadcast this schedules.
    this.state.doc.onTyped(({ heldBySave }) => {
      // What a save removed as it went goes with that save, saved again if that fails.
      if (heldBySave) this.live.typed();
      else this.edited();
    });
    // Every clip taken settles the burn-after-read the tab chose for one not created yet.
    this.state.onClipTaken((clip) => this.actions.settleBurnChoice(clip));
    this.state.doc.onRemovedUnstorable((count) => {
      this.inTab.say((m) => m.clip.notice.removedUnstorable(count));
    });
  }

  open() {
    // A change any page of the tab sends shows here, and its response is applied.
    const showTabWrites = () =>
      this.state.showTabWrites({
        burnGuess: this.inTab.burn.newest,
        expiryGuess: this.inTab.expiry.newest,
        stuckWrite: this.inTab.stuckWrite,
        burnForNewClip: this.inTab.burn.forNewClip,
      });
    this.leaveTab ??= this.inTab.join({
      // `DraftKeeper.listen` adopts it (`adoptTabEncryption`): it keeps listening after close
      // while it holds text.
      encryptedHere: () => {},
      changed: showTabWrites,
      // Applied to the clip shown here; for another made under the name since, it loads.
      settingAnswered: (clip) =>
        void this.state.serialize(async () => {
          if (this.state.clip?.createdAt === clip.createdAt) this.actions.takeSettingChanged(clip);
          else if (!this.state.ended) void this.loader.reload();
        }),
      writeFailed: (why) => void this.state.notify(why),
      told: (news) => void this.state.notify(news, "info"),
      revealed: (revealed) => void this.state.serialize(() => takeRevealed(this, revealed)),
    });
    showTabWrites();
    this.autosave.open();
    this.words.open();
    this.keys.open();
    this.loader.open();
    this.releaseGuard ??= guardLeaving(this.leavingLosesWords);
    this.drafts.open();
  }

  /**
   * The page's link now carries `secret` after the clip's name (null: none), as the address bar
   * was edited or written: a clip waiting on a link's key, locked or sealed, is shown again under
   * the key it makes.
   */
  followLink(secret: string | null) {
    if (!this.keys.link.follow(secret)) return;
    void this.state.serialize(() => this.display.showAgainForLink());
  }

  close() {
    this.drafts.close();
    this.autosave.close();
    this.words.close();
    this.keys.close();
    this.loader.close();
    this.expiry.close();
    this.live.cancelBroadcast();
    this.releaseGuard?.();
    this.releaseGuard = null;
    this.leaveTab?.();
    this.leaveTab = null;
  }

  /**
   * Adopts `key`, under which a session in this tab, this one included, encrypted the clip, as
   * `committed`: seals text rescued here under it, then takes it or loads the clip, so text held
   * here is saved and kept only under it from then on, a closed editor's too. `DraftKeeper` calls
   * it while it listens to the tab: from open until closed and holding no text.
   */
  adoptTabEncryption(key: CryptoKey, committed: CommittedEncryption) {
    const { state } = this;
    // At once, though the clip shown here may be another made under the name: text rescued so
    // far was typed under that name, which the user meant to encrypt.
    this.words.sealEarlier(key, lockOfHeld(committed.held));
    // In the queue: a save in flight commits first, so the clip it made is the one checked. Until
    // the key is taken, or a load shows the clip, nothing leaves as plaintext (`keptBack`).
    void state.serialize(async () => {
      const { clip } = state;
      const sameClip = (clip?.createdAt ?? null) === committed.createdAt;
      const alreadyTaken = state.key === key;
      // Saved over since it committed: this session has the clip as it is now.
      const movedPast = clip !== null && sameClip && clip.version > committed.version;
      if (alreadyTaken || movedPast) return;
      const takeNow = sameClip && this.inTab.lastEncryption?.key === key;
      // Showing an older clip under the name, text held back from it until the key is taken.
      const heldBack = state.encryption.untakenTabEncryption !== null;
      if (takeNow) state.takeTabEncryption(committed.held);
      // The load shows the clip as it is now, opened with the key the tab holds if that opens it.
      if (takeNow || heldBack) void this.loader.reload();
    });
  }

  /**
   * Schedules a save when the doc holds changes that no save the server confirmed holds
   * (`unsaved`): after a save or a load that may have left some, whether that save committed or
   * not.
   */
  saveIfUnsaved() {
    if (this.state.doc.unsaved) this.autosave.markDirty();
  }

  /** Sets the text to `value` as this device's edit, outside the editor. */
  edit = (value: string) => this.state.doc.edit(value);

  /** This device changed the text: saves it and shows it to the other devices as typed. */
  private edited() {
    this.words.edited();
    this.autosave.markDirty();
    this.channel.noteTyping();
    this.live.typed();
  }

  get channel() {
    return this.link;
  }

  /** The clip shown, by its identity, for a change asked for on it; null while none shows. */
  get clipShown(): ClipRef | null {
    const clip = this.state.clipAsShown;
    return clip && { slug: this.slug, createdAt: clip.createdAt };
  }

  setChannel(link: ChannelLink) {
    this.link = link;
  }

  /**
   * The clip is gone (expired, deleted elsewhere): stop syncing but keep the text on screen. A
   * sealed or locked clip has no text shown to keep, so the page says only that it is gone.
   */
  end(reason: Message) {
    this.autosave.stop();
    this.live.cancelBroadcast();
    this.keys.forgetAllKeys();
    this.state.setEnded(reason);
    // Nothing of the clip shows behind its seal or its lock: the screen says it is gone.
    const { phase } = this.state;
    const shownNothing =
      phase.kind === "sealed" ? phase.clip : phase.kind === "locked" ? phase.on : null;
    if (shownNothing) this.state.setPhase({ kind: "gone", reason, of: shownNothing.createdAt });
  }

  /**
   * Whether closing the tab loses text only this screen shows (`guardLeaving` asks first): unsaved
   * edits, rescued text offered to copy or waiting on a save to be, text kept under an earlier
   * passphrase, or a read-only clip's text, which the server no longer has. Saves in flight and
   * rescued text handed to the next editor guard themselves (`Autosave`,
   * `ClipInTab.handOverWords`); `DraftKeeper.holdsWordsToKeep` asks what a discarded tab keeps.
   */
  private readonly leavingLosesWords = () => {
    const { doc, rescued, readOnly } = this.state;
    const { lockedDraft } = this.state.getSnapshot();
    const atRisk = doc.unsaved || rescued !== null || lockedDraft || this.words.waiting;
    return atRisk || (readOnly && doc.text !== "");
  };
}
