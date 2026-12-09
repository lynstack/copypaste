import { api, ApiError, siteLimits, takeClip, type ClipGetResponse } from "#/shared/api";
import type { Message } from "#/shared/i18n";
import { errorMessage, singleFlight } from "#/shared/lib";
import { preloadRealtime } from "#/shared/realtime";
import { lockedOnOf } from "./clip-display";
import type { ClipSession } from "./clip-session";
import { isUnder } from "./key-match";
import { showRevealed } from "./reveal-sealed";
import { sealedPhase } from "./sealed-phase";
import { CREATED_ELSEWHERE, ENCRYPTION_CHANGED } from "../text/save-errors";

/** Loads the clip from the server and shows it: on open, and whenever this tab may be behind. */
export class ClipLoader {
  /**
   * Whether the first load found the clip, or found the name holding none; false after a server
   * error, a refusal or no response.
   */
  private loaded = false;
  private firstLoad: { canceled: boolean } | null = null;
  /** A message said a reader revealed this burn-after-read clip. */
  private revealedHint = false;
  private freeAfter: string | null = null;
  /**
   * Why the last fetch `reload` ran failed; null when the server returned the clip, found it
   * unchanged, or found it gone.
   */
  reloadFailure: Error | null = null;
  /**
   * Whether the last fetch `reload` ran found the clip as this tab held it (the server said it is
   * unchanged); false when it brought a change, found it gone, failed, or couldn't ask so.
   */
  reloadFoundSame = false;
  /**
   * Fetches the clip again whenever this tab may be behind. Bursts collapse into at most two
   * fetches. Resolves before the clip shows when its take waits for the session's queue; why its
   * fetch failed, if it did, is `reloadFailure` then.
   */
  readonly reload = singleFlight(async () => {
    this.reloadFoundSame = false;
    this.reloadFailure = await this.fetchLatest({ takeInQueue: true });
  });

  /**
   * `reload` for work that holds the session's queue already (a save merging a stale refusal, a
   * refused fence), which would otherwise wait on itself: fetches at once and takes the clip
   * before it resolves. Resolves null once the server responded (the clip taken, found unchanged
   * or gone), or the error the fetch or the take failed with, for a caller to throw or ignore.
   */
  readonly reloadHoldingQueue = () => this.fetchLatest({ takeInQueue: false });

  constructor(private readonly session: ClipSession) {}

  /** Loads the clip; shown again (React's `<Activity>`) with text on screen, catches up instead. */
  open() {
    const { state } = this.session;
    if (this.loaded && (state.clip || state.doc.text)) {
      // A clip that ended or was revealed here has nothing to catch up on.
      if (!state.readOnly) void this.reload();
      return;
    }
    const run = { canceled: false };
    this.firstLoad = run;
    // Download the live-sync client, and ask the site's limits, while the clip loads, instead of
    // after it renders.
    void preloadRealtime();
    siteLimits.prefetch();
    const taken = takeClip(this.session.slug);
    void (async () => {
      try {
        const res = await taken.res;
        if (run.canceled) return;
        this.loaded = true;
        state.noteLoaded();
        await this.session.display.showLoaded(res.clip, taken.requestedAt);
        this.session.drafts.mergeAfterFirstLoad();
      } catch (err) {
        if (run.canceled) return;
        if (err instanceof ApiError && err.clipGone) {
          this.loaded = true;
          state.noteLoaded();
          // Before the editor shows: text typed into it never waits on storage later.
          await this.session.keys.ready();
          if (run.canceled) return;
          // Burned by this tab's reveal, as when a language switch opens the page again after it.
          const revealed = this.session.inTab.forgetRevealedIfStale();
          if (revealed) {
            await showRevealed(this.session, revealed);
            this.session.drafts.mergeAfterFirstLoad();
            return;
          }
          this.session.keys.forgetKeysOpeningNothing({
            found: null,
            requestedAt: taken.requestedAt,
          });
          this.noteNameFree(taken.requestedAt);
          // A secret link's clip ended, unless this tab made its key for a clip not created yet,
          // the one key `forgetKeysOpeningNothing` leaves held: it is for no clip the name holds.
          const { keys } = this.session;
          const endedSecret = keys.holdsLinkKey ? null : keys.link.secret;
          if (endedSecret !== null) {
            state.setPhase({ kind: "gone", reason: (m) => m.clip.ended.linkGone });
            this.session.drafts.mergeAfterFirstLoad();
            // Text kept under a key the link's secret opens, which no clip takes now: offered to
            // copy.
            await this.session.drafts.locked.offerOpenedByLink(endedSecret);
            return;
          }
          this.session.keys.takeHeldForNew();
          state.setPhase({ kind: "new" });
          state.doc.startNew();
        } else state.setPhase({ kind: "error", message: errorMessage(err) });
        this.session.drafts.mergeAfterFirstLoad();
      }
    })();
  }

  close() {
    if (this.firstLoad) this.firstLoad.canceled = true;
  }

  /**
   * The newest clip this page knows gone, as its loads found the name free; null when none: what
   * burn-after-read chosen here is for a clip made after (`TabBurn.chooseForNewClip`).
   */
  get nameFreeAfter(): string | null {
    return this.freeAfter;
  }

  /** A load asked for at `requestedAt` found the name free: every clip found by then is gone. */
  private noteNameFree(requestedAt: number) {
    this.freeAfter = this.session.inTab.burn.newestFoundBy(requestedAt);
  }

  /**
   * A create was refused in a way that says the text here can't join the clip another device made
   * meanwhile (the caller tells by the refusal): loads it, then opens it offering the text as
   * rescued; `orElse` when the load fails. With a clip shown meanwhile, neither. Resolves whether
   * the text was offered saying `reason`.
   */
  async openCreatedElsewhere(reason: Message, orElse: () => void): Promise<boolean> {
    const requestedAt = Date.now();
    const res = await api.get(this.session.slug).catch(() => null);
    if (this.session.state.showsClip) return false;
    if (!res) {
      orElse();
      return false;
    }
    const offered = this.session.words.rescueUnsaved(reason);
    await this.session.display.showLoaded(res.clip, requestedAt);
    return offered;
  }

  noteRevealed() {
    this.revealedHint = true;
  }

  /**
   * Another device created the clip while this tab waited on the unused name. Text typed here
   * merges into it under the same key or none (`ClipDisplay.showText`); under another, it opens,
   * offering the text to copy. `requestedAt`: when the fetch that found it was asked for.
   */
  private async openCreatedMeanwhile(c: ClipGetResponse["clip"], requestedAt: number) {
    const { state, autosave, words } = this.session;
    const typed = autosave.hasPendingSaves() || state.doc.text !== "";
    if (!typed) return this.session.display.showLoaded(c, requestedAt);
    const { key } = state;
    const sameKey = !("sealed" in c || "locked" in c) && isUnder(c, key ? state.keyId : null);
    if (!sameKey) {
      words.rescueUnsaved(CREATED_ELSEWHERE);
      return this.session.display.showLoaded(c, requestedAt);
    }
    state.takeWholeClip(c);
    try {
      const under = state.heldKey;
      await this.session.display.showText(c, under, {
        replace: false,
        unmerged: CREATED_ELSEWHERE,
      });
    } catch {
      words.rescueUnsaved(CREATED_ELSEWHERE);
      return this.session.display.showLoaded(c, requestedAt);
    }
    state.setPhase({ kind: "ready" });
    this.session.saveIfUnsaved();
  }

  /**
   * The fetch behind `reload`: merges what changed with this device's unsaved text. Text under
   * this tab's key is applied in the session's queue (`takeInQueue`), so it is never applied
   * between a save taking the text and that save's response, which would leave the save's record
   * of the server behind it.
   */
  private async fetchLatest({ takeInQueue }: { takeInQueue: boolean }): Promise<Error | null> {
    const { session } = this;
    const { state } = session;
    const waitingForClip = !state.showsClip;
    const held = state.heldForEtag;
    const requestedAt = Date.now();
    try {
      const res = held ? await api.getIfChanged(session.slug, held) : await api.get(session.slug);
      state.noteLoaded();
      // Still as this tab holds it: nothing to take.
      if (!res) {
        if (takeInQueue) this.reloadFoundSame = true;
        return null;
      }
      const take = () => this.takeLatest(res.clip, { waitingForClip, requestedAt });
      // A clip sealed or under another key now: shown at once, so nothing more goes out as it was.
      // Under the key a change of this tab's is saving, it is that change: it waits in the queue
      // for that change's response.
      const c = res.clip;
      const under = (k: { key: CryptoKey | null; keyId: string | null } | null) =>
        k !== null &&
        // Its locked form and its seal name the key it is under, as its whole clip does.
        ("locked" in c || "sealed" in c
          ? c.keyId !== null && c.keyId === k.keyId
          : isUnder(c, k.key ? k.keyId : null));
      const urgent = !((this.session.state.textShown && under(state)) || under(state.changingKey));
      // Not awaited in the queue: a later fetch, perhaps urgent, mustn't wait behind a save for it.
      // Taken late, it changes nothing a newer one showed (older versions are skipped).
      if (takeInQueue && !urgent) void state.serialize(take);
      else await take();
      return null;
    } catch (err) {
      if (!(err instanceof ApiError && err.clipGone)) {
        return err instanceof Error
          ? err
          : new Error("The clip couldn't be loaded", { cause: err });
      }
      state.noteLoaded();
      // The name empty: a page waiting on it keeps waiting.
      if (waitingForClip) this.noteNameFree(requestedAt);
      else
        session.end(this.revealedHint ? (m) => m.clip.ended.revealed : (m) => m.clip.ended.deleted);
      return null;
    }
  }

  /**
   * Shows a clip just fetched, asked for at `requestedAt`, `waitingForClip` if none was shown when
   * the fetch began.
   */
  private async takeLatest(
    c: ClipGetResponse["clip"],
    taken: { waitingForClip: boolean; requestedAt: number },
  ) {
    const { waitingForClip, requestedAt } = taken;
    const { state, words } = this.session;
    if (waitingForClip) {
      if (!state.showsClip) await this.openCreatedMeanwhile(c, requestedAt);
      return;
    }
    // Read before a save that has since committed, or from a clip deleted since: older than what
    // shows, whole, sealed or locked.
    if (state.isOlderThanShown(c)) return;
    if ("locked" in c) {
      // Asked for before this tab proved its key, as its own change gave it: asked for again.
      if (this.session.keys.provenKeyIds.includes(c.keyId)) return void this.reload();
      // Under a key this tab proves none of: its text, sent under the old one, can't commit.
      words.rescueOnceSaved(ENCRYPTION_CHANGED);
      await this.session.display.showLocked(lockedOnOf(c));
      return;
    }
    if ("sealed" in c) {
      words.rescueOnceSaved((m) => m.clip.unsaved.burnOn);
      state.setPhase(sealedPhase(c));
      return;
    }
    const underThisKey = isUnder(c, state.key ? state.keyId : null);
    const sameClip = state.clip?.createdAt === c.createdAt;
    if (this.session.state.textShown && underThisKey) {
      // Another clip under the name, made since: nothing typed here was typed on it.
      if (!sameClip) words.rescueUnsaved(CREATED_ELSEWHERE);
      state.takeWholeClip(c);
      try {
        await this.session.display.showText(c, state.heldKey, { replace: !sameClip });
        return;
      } catch {
        // Unreadable under this key though its key id is the same: locked, like a changed key.
      }
    }
    // Locked, under the key just taken: an unlock, whose open merges the text locked out.
    const unlocks = state.phase.kind === "locked" && underThisKey;
    if (!unlocks) words.rescueOnceSaved(ENCRYPTION_CHANGED);
    await this.session.display.apply(c);
  }
}
