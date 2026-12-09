import { removeUnstorableText } from "@copypaste/core/text-size";
import {
  clipKeys,
  createUnderFreeName,
  extendedExpiry,
  generateMemorableSlug,
  initialExpiry,
  type NewClipAttempt,
  newClipRequest,
} from "#/entities/clip";
import {
  api,
  ApiError,
  primeClip,
  siteLimits,
  type ClipMeta,
  type IdempotencyKey,
} from "#/shared/api";
import { clearOwnerToken } from "#/shared/auth";
import { type Lifetime, longestLifetime } from "#/shared/config";
import { linkSecretOf, tabKeys } from "#/shared/crypto";
import { type Message, ShownError } from "#/shared/i18n";
import { errorMessage, serverNow } from "#/shared/lib";
import { clipInTab } from "./clip-in-tab";
import type { ClipSession } from "./clip-session";
import {
  encryptAsSecretLink,
  encryptWithPassphrase,
  turnEncryptionOff,
} from "./encryption-actions";
import { keySlotActions } from "./key-slot-actions";
import { revealSealed } from "./reveal-sealed";
import type { BurnFound } from "./tab-burn";
import type { ExpiryChange } from "./tab-write";

/**
 * What the user can do to a clip besides typing: encryption, burn-after-read, expiry, deleting,
 * revealing, unlocking and saving the text as a new clip. Changes apply optimistically where they
 * can and roll back with a message when the server refuses.
 */
export class ClipActions {
  constructor(private readonly session: ClipSession) {}

  /** Runs a user action, reporting its failure on this page; resolves whether it succeeded. */
  act = (fn: () => Promise<void>): Promise<boolean> =>
    this.reporting(fn, (why) => this.session.state.notify(why));

  /**
   * Runs a user action that sends a write through the tab's outbox, reporting its failure on
   * every page of the tab (`ClipInTab.writeFailed`); resolves whether it succeeded.
   */
  actInTab = (fn: () => Promise<void>): Promise<boolean> =>
    this.reporting(fn, (why) => this.session.inTab.writeFailed(why));

  private async reporting(
    fn: () => Promise<void>,
    report: (why: Message) => void,
  ): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (err) {
      // A missing file is not a missing clip: the clip ends only when it is the one gone.
      if (err instanceof ApiError && err.clipGone) {
        this.session.end((m) => m.clip.ended.goneOrDeleted);
        return false;
      }
      report(errorMessage(err));
      // Asked for on a clip since deleted: show the one the name holds now.
      if (err instanceof ApiError && err.code === "replaced") void this.session.loader.reload();
      return false;
    }
  }

  /** Encrypts the clip under a key made from `passphrase` (`encryptWithPassphrase`). */
  enableEncryption = (passphrase: string) =>
    encryptWithPassphrase(this.session, this.actInTab, passphrase);

  /** Encrypts the clip as a secret link (`encryptAsSecretLink`). */
  enableSecretLink = () => encryptAsSecretLink(this.session, this.actInTab);

  /** Turns encryption off (`turnEncryptionOff`). */
  disableEncryption = () => turnEncryptionOff(this.session, this.actInTab);

  /** Adds, changes and removes the ways an encrypted clip opens (`keySlotActions`). */
  get keySlots() {
    return keySlotActions(this.session, this.actInTab, (clip) => this.takeSettingChanged(clip));
  }

  /**
   * Gives the clip burn-after-read `value` through the tab's outbox. Every page of the tab shows
   * it at once, until the server responds (`TabBurn`). It is sent once the tab's earlier changes
   * have their responses, over the setting's version as the tab last heard it (`burnVersion`), so
   * of two changes the older can't commit after the newer, and text saved meanwhile never stands
   * in its way; a newer change chosen while it waits its turn replaces it. When it is refused
   * because another device changed the setting since, the clip is loaded (retried while the load
   * can't reach the server), the change still shown as pending meanwhile: if the clip has
   * `value`, or the tab chose a newer change since, the change is done; otherwise every page says
   * another device changed it. With no clip yet, it is chosen for the one the tab creates
   * (`TabBurn.chooseForNewClip`), and nothing is sent.
   */
  setBurn = (value: boolean) => {
    const { state, inTab } = this.session;
    return this.actInTab(async () => {
      if (!state.clip) {
        inTab.burn.chooseForNewClip(value, this.session.loader.nameFreeAfter);
        return;
      }
      // The clip shown now, not one a fetch queued ahead of this change may show by the time it
      // is sent.
      await this.changeBurn(value, state.clip);
    });
  };

  /**
   * This session took `clip` (`ClipState.onClipTaken`), or found it sealed: settles the
   * burn-after-read the tab chose for a clip not created yet (`TabBurn.settle`), giving the tab's
   * own clip the setting chosen last, if it lacks it, as a change of that clip.
   */
  settleBurnChoice(clip: BurnFound) {
    const wanted = this.session.inTab.burn.settle(clip);
    const { burnVersion } = clip;
    if (wanted === null || burnVersion === undefined) return;
    void this.actInTab(() => this.changeBurn(wanted, { createdAt: clip.createdAt, burnVersion }));
  }

  /** `setBurn`'s change of `target`, the clip made at its `createdAt`, to `value`. */
  private async changeBurn(value: boolean, target: Pick<ClipMeta, "createdAt" | "burnVersion">) {
    const { state, slug, inTab, loader } = this.session;
    const { createdAt } = target;
    const tag = { kind: "burn", value, createdAt } as const;
    const turn = inTab.burn.takeTurn();
    const build = () => {
      // The page's clip may not show yet a response another page of the tab received.
      const known = inTab.burn.answeredVersion(createdAt) ?? 0;
      const shown = state.clip?.createdAt === createdAt ? state.clip : target;
      const baseBurnVersion = Math.max(shown.burnVersion, known);
      const body = { burnAfterRead: value, mustExist: true, baseCreatedAt: createdAt };
      let sent = false;
      return (idempotencyKey: IdempotencyKey) =>
        state.serialize(async () => {
          // Replaced by a newer change while it waited for the session's queue: never sent, it
          // can't commit, and the newer one decides. A request sent once is retried all the same.
          if (!sent && !inTab.burn.isLatest(turn)) return null;
          sent = true;
          const res = await api.save(slug, { ...body, baseBurnVersion }, { idempotencyKey });
          this.takeSettingChanged(res.clip);
          return res;
        });
    };
    // In the queue, so a save whose response arrived meanwhile is applied first; retried until the
    // load gets a response.
    const load = () => () =>
      state.serialize(async () => {
        const failed = await loader.reloadHoldingQueue();
        if (failed) throw failed;
      });
    let refusal: unknown;
    try {
      const res = await inTab.send(tag, build);
      if (!res) return;
      inTab.burn.answered(res.clip);
      // Carried out before, then changed by another device: said as a refusal would be.
      if (!res.created && res.replayed && res.clip.burnAfterRead !== value) {
        inTab.writeFailed((m) => m.api.refusals.settingChanged);
      }
      return;
    } catch (err) {
      refusal = err;
    }
    if (refusal instanceof ApiError && refusal.clipGone) throw refusal;
    if (!(refusal instanceof ApiError && refusal.code === "settingChanged")) {
      // Refused: what the server holds shows once fetched.
      void loader.reload();
      inTab.writeFailed(errorMessage(refusal));
      return;
    }
    try {
      await inTab.send(tag, load);
    } catch (err) {
      if (err instanceof ApiError && err.clipGone) throw err;
      inTab.writeFailed(errorMessage(err));
      return;
    }
    const now = state.clip;
    // Another device gave it the same value, or the tab chose again since: done.
    const same = now?.createdAt === createdAt && now.burnAfterRead === value;
    if (same || !inTab.burn.isLatest(turn) || state.ended) return;
    inTab.writeFailed(errorMessage(refusal));
  }

  /**
   * Adds `minutes` to the clip shown; nothing while none shows, nor one kept while in use, nor
   * while the tab knows no limits (the control is not shown then).
   */
  extend = (minutes: number) => {
    const { state, clipShown } = this.session;
    // Added to a change still in flight, so two taps add twice.
    const current = state.expiryShown;
    const limits = siteLimits.get();
    if (!clipShown || !current || !limits) return;
    const guess = {
      createdAt: clipShown.createdAt,
      expiresAt: extendedExpiry(current, minutes, longestLifetime(limits), serverNow()),
    };
    void this.changeExpiry(guess, (base, idempotencyKey) =>
      api.extend(clipShown, minutes, base, { idempotencyKey }),
    );
  };

  /**
   * Creator only: gives the clip shown `ttlMinutes` from now, or keeps it while in use (`null`);
   * nothing while none shows.
   */
  setLifetime = (ttlMinutes: Lifetime) => {
    const { clipShown } = this.session;
    if (!clipShown) return;
    const guess = {
      createdAt: clipShown.createdAt,
      expiresAt: initialExpiry(ttlMinutes, serverNow()),
    };
    void this.changeExpiry(guess, (base, idempotencyKey) =>
      api.setLifetime(clipShown, ttlMinutes, base, { idempotencyKey }),
    );
  };

  /** Deletes the clip shown; resolves false, sending nothing, while none shows. */
  destroy = () => {
    const { state, autosave, slug, inTab, clipShown } = this.session;
    if (!clipShown) return Promise.resolve(false);
    return this.actInTab(async () => {
      autosave.stop();
      try {
        await inTab.send(
          { kind: "delete" },
          () => (idempotencyKey) =>
            state.serialize(() => api.remove(clipShown, { idempotencyKey })),
        );
      } catch (err) {
        // Not deleted: text typed meanwhile, or still unsaved, is saved after all.
        const gone = err instanceof ApiError && err.clipGone;
        if (!gone && !state.ended) autosave.resume(state.doc.unsaved);
        throw err;
      }
      clearOwnerToken(slug);
      this.session.keys.forgetAllKeys();
      state.setPhase({ kind: "gone", reason: (m) => m.clip.ended.youDeleted });
    });
  };

  /** Reveals the sealed clip shown (`revealSealed`). */
  reveal = () => revealSealed(this.session, this.actInTab);

  /**
   * Opens the clip the page is locked on with `passphrase`, through its passphrase slot: takes the
   * key, then loads the clip again proving it, which shows it opened, sealed for its reveal, or
   * locked on a key changed since, which a notice says. Resolves false when the passphrase opens
   * no slot (a clip with none counts) or its text, for the form to say so; true otherwise, a failed
   * load or deriving the slot's key failing said by a notice. `remember`: keeps the slot's key on
   * this device once the clip opens.
   */
  unlock = async (passphrase: string, remember: boolean): Promise<boolean> => {
    const { state, slug, loader } = this.session;
    const { phase } = state;
    if (phase.kind !== "locked") return false;
    const { on } = phase;
    let opened;
    try {
      opened = await clipKeys.openWithPassphrase(slug, on.keyId, on.slots, passphrase);
    } catch {
      // Web Crypto's own error names an algorithm, not what to do.
      state.notify((m) => m.clip.locked.cantDerive);
      return true;
    }
    if (!opened) return false;
    const held = { ...opened.key, opener: opened.opener, slots: on.slots };
    state.setKey(held);
    // Through the loads' one flight, so no other load shows the clip meanwhile.
    await loader.reload();
    if (loader.reloadFailure) {
      state.notify(errorMessage(loader.reloadFailure));
      return true;
    }
    const after = state.phase;
    if (after.kind === "locked") {
      // Its text doesn't open under the key the slot opened: as a wrong passphrase.
      if (after.on.keyId === held.keyId) return false;
      state.notify((m) => m.api.refusals.encryption);
      return true;
    }
    // Once loaded, so the key kept names the clip it opens.
    if (remember) void this.session.keys.setRemembered(true);
    return true;
  };

  /**
   * Copies the text into a brand-new clip, encrypted the same way (a key of its own, opened by the
   * same passphrase or link's secret), and opens it; a create whose response was lost is retried
   * unchanged (`createUnderFreeName`). Never rejects (`act`): a failure is said in a notice, and
   * the copy isn't made. Under a key whose slot this tab can't seal into (one remembered on the
   * device), the notice asks to unlock first.
   */
  saveAsNewClip = () => {
    const { state } = this.session;
    return this.act(async () => {
      const opener = state.heldKey?.opener ?? null;
      // Without a NUL another device's append brought, which the new clip couldn't store.
      const text = removeUnstorableText(state.doc.text);
      const removed = state.doc.text.length - text.length;
      const inputs = {
        text,
        passphrase: null,
        opener,
        burnAfterRead: false,
        ttlMinutes: undefined,
      };
      const made = await newClipRequest(inputs).catch(() => {
        throw new ShownError((m) => m.clip.notice.copyNeedsUnlock);
      });
      const attempt: NewClipAttempt = { slug: generateMemorableSlug(), bodyFor: made.bodyFor };
      const requestedAt = Date.now();
      const { slug, saved: res } = await createUnderFreeName(attempt);
      if (res.created) primeClip(slug, { clip: res.clip }, requestedAt);
      const { key } = made;
      if (key) tabKeys().hold(slug, { ...key, createdAt: res.clip.createdAt, keptAt: Date.now() });
      if (removed > 0) {
        const news: Message = (m) => m.clip.notice.removedUnstorable(removed);
        clipInTab(slug).holdNewsFor(res.clip.createdAt, news);
      }
      // Under the same key: a secret link's copy opens only at a link carrying its secret too.
      this.session.showClip(slug, made.key && linkSecretOf(made.key));
    });
  };

  /** The server responded to a setting's change with the clip at its new version; in the queue. */
  takeSettingChanged(clip: ClipMeta) {
    const { state } = this.session;
    state.advanceIfNextVersion(clip);
    state.applyWithoutText({ created: false, clip });
  }

  /**
   * Sends a change of the expiry of the clip made at `guess.createdAt` to `guess.expiresAt`
   * through the tab's outbox, after the tab's earlier ones have their responses, so the server
   * applies them in the order chosen, over the expiry's version as the tab last heard it. Every
   * page of the tab showing that clip shows the newest change's guess until it settles
   * (`ClipInTab.expiry`); then the clip from the server's last response or, after a refusal, as a
   * fetch finds it.
   */
  private changeExpiry(
    guess: Omit<ExpiryChange, "kind">,
    request: (
      baseExpiryVersion: number,
      idempotencyKey: IdempotencyKey,
    ) => Promise<{ clip: ClipMeta }>,
  ) {
    const { state, loader, inTab } = this.session;
    // If the page stops showing the clip before the change is sent, it is sent over this version.
    const chosenAt = state.clip?.expiryVersion ?? 0;
    const build = () => {
      const { clip } = state;
      const shown = clip?.createdAt === guess.createdAt ? clip.expiryVersion : chosenAt;
      // The page's clip may not show yet a response another page of the tab received.
      const known = inTab.expiry.answeredVersion(guess.createdAt);
      const base = Math.max(shown, known ?? 0);
      return (idempotencyKey: IdempotencyKey) =>
        state.serialize(async () => {
          const res = await request(base, idempotencyKey);
          this.takeSettingChanged(res.clip);
          return res;
        });
    };
    return this.actInTab(async () => {
      try {
        const res = await inTab.send({ kind: "expiry", ...guess }, build);
        inTab.expiry.answered(res.clip);
      } catch (err) {
        // Another device may have changed the expiry: what the server holds shows once fetched.
        if (!(err instanceof ApiError && err.clipGone)) void loader.reload();
        throw err;
      }
    });
  }
}
