import {
  type ClipKeyLock,
  type ClipLoadSeen,
  clipKeys,
  type HeldKey,
  opensNothing,
  type SlotOpener,
} from "#/entities/clip";
import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import {
  forgetStoredKey,
  forgetStoredKeyIf,
  loadStoredKey,
  storeKey,
  type StoredKey,
  tabKeys,
  type TabKey,
  watchStoredKey,
} from "#/shared/crypto";
import type { ClipSession } from "./clip-session";
import { LinkKey } from "./link-key";

const KEPT_MS = REMEMBERED_KEY_DAYS * 24 * 60 * 60_000;

/**
 * The opener of the slot key this device keeps: it opens the slot, but can't seal into it, and
 * knows no link's secret, which is never stored (the clip's key gives the link again).
 */
function openerOf({ slot }: StoredKey): SlotOpener {
  const opens = { salt: slot.salt, keys: { unwrap: slot.unwrap, wrap: null } };
  return slot.kind === "link"
    ? { kind: "link", secret: null, ...opens }
    : { kind: slot.kind, ...opens };
}

/** A tab key as `opensNothing` weighs it: by the slot its opener opens. */
const keptSlotOf = (held: TabKey) => ({
  salt: held.opener.salt,
  createdAt: held.createdAt,
  keptAt: held.keptAt,
});

/** A stored key as `opensNothing` weighs it. */
const storedSlotOf = (stored: StoredKey) => ({
  salt: stored.slot.salt,
  createdAt: stored.createdAt,
  keptAt: stored.keptAt,
});

/**
 * The clip's key, held in this tab's memory until a reload, so the page mounted again (as a
 * language switch does) opens the clip without its passphrase; and the key of the slot it was
 * opened through, kept on this device when the user asks, so a reload does too, for
 * `REMEMBERED_KEY_DAYS` from when it was asked, through new keys of the clip that keep that slot.
 * The tab's key is forgotten when this tab's key changes (another key, encryption turned off),
 * the clip ends, or a load shows it opens nothing (`opensNothing`); the device's when its slot
 * goes too. A secret link's key is opened again from the page's link (`link`).
 */
export class KeyMemory {
  /**
   * What this device keeps for the clip, read when the session opens and whenever another tab
   * changes it, so unlocking with it never waits on storage while the text can be typed in.
   */
  private stored: StoredKey | null = null;
  private loading: Promise<void> = Promise.resolve();
  // The slot key this tab shows as kept, by its salt; null while the switch is off.
  private kept: { salt: string; until: number } | null = null;
  private readonly tab = tabKeys();
  // The id of the key this session last held in the tab's memory.
  private heldKeyId: string | null = null;
  private unwatch = () => {};
  /** The secret the page's link carries, and the key it opens for the clip. */
  readonly link: LinkKey;

  constructor(private readonly session: ClipSession) {
    this.link = new LinkKey(session.slug);
    session.state.onKeyChanged(() => {
      this.holdInTab();
      if (this.kept && !this.keptOpensHeld()) void this.forget();
    });
    session.state.subscribe(() => this.nameCreatedClip());
  }

  open() {
    this.unwatch = watchStoredKey(this.session.slug, () => void this.sync());
    this.loading = this.read();
  }

  close() {
    this.unwatch();
    this.unwatch = () => {};
  }

  /** Resolves once the key kept when the session opened has been read. */
  ready(): Promise<void> {
    return this.loading;
  }

  /**
   * The clip key `lock` names (null: an unencrypted clip, which has none) that this tab holds, or
   * that a slot key at hand opens through its slot: the one this tab holds, `others` (one the
   * session held before), the one this device keeps, or the page's link's secret
   * (`LinkKey.openFor`); null: none.
   */
  async keyAtHandFor(
    lock: ClipKeyLock | null,
    others: readonly SlotOpener[] = [],
  ): Promise<HeldKey | null> {
    if (!lock) return null;
    const held = this.tab.held(this.session.slug);
    if (held?.keyId === lock.keyId) return { ...held, slots: lock.slots };
    const stored = this.liveStored();
    const openers = [held?.opener, ...others, stored && openerOf(stored)].filter((o) => !!o);
    const found = await clipKeys.openWithOpeners(
      this.session.slug,
      lock.keyId,
      lock.slots,
      openers,
    );
    if (found) return { ...found.key, opener: found.opener, slots: lock.slots };
    return this.link.openFor(lock);
  }

  /**
   * Takes the key `keyAtHandFor` finds for the clip `lock` names, with `others`, if any, as kept
   * on this device when it came from there (`take`). Resolves whether it took one: not with a key
   * held already, or taken meanwhile, which is newer than this find.
   */
  async restore(lock: ClipKeyLock, others: readonly SlotOpener[] = []): Promise<boolean> {
    const { state } = this.session;
    if (state.key) return false;
    const atHand = await this.keyAtHandFor(lock, others);
    if (!atHand || state.key) return false;
    state.setKey(atHand);
    const stored = this.liveStored();
    if (stored && stored.slot.salt === atHand.opener.salt) this.take(stored);
    return true;
  }

  /**
   * The ids of the clip keys this tab's requests prove now (`TabKeys.proven`): the one it holds,
   * and one a change of the tab's is giving the clip, with no response yet.
   */
  get provenKeyIds(): readonly string[] {
    return this.tab.proven(this.session.slug).map((key) => key.keyId);
  }

  /**
   * Whether this tab holds the key the page's link's secret opens: a page of the tab turned a
   * secret link on with it, for a clip not created yet, or opened the clip with it.
   */
  get holdsLinkKey(): boolean {
    const opener = this.tab.held(this.session.slug)?.opener;
    return opener?.kind === "link" && opener.secret === this.link.secret;
  }

  /**
   * The name holds no clip, by a load `forgetKeysOpeningNothing` took: takes the key this tab
   * still holds for it, which a page of it encrypted the name under before any clip was made, so
   * text typed here is saved under it, as there.
   */
  takeHeldForNew() {
    const held = this.tab.held(this.session.slug);
    if (held && !this.session.state.key) this.session.state.setKey(held);
  }

  /**
   * Forgets each key `load` shows opens nothing (`opensNothing`): the one this tab holds, and those
   * kept in this device's storage, which it deletes (the copy read from it opens no slot either).
   */
  forgetKeysOpeningNothing(load: ClipLoadSeen) {
    const { slug } = this.session;
    const held = this.tab.held(slug);
    if (held && opensNothing(keptSlotOf(held), load)) this.tab.forget(slug, held.keyId);
    // Nothing is kept for a browser that refuses storage.
    const drops = (stored: StoredKey) => opensNothing(storedSlotOf(stored), load);
    void forgetStoredKeyIf(slug, drops).catch(() => {});
  }

  /** Keeps the tab's slot key on this device, or forgets it; resolves whether it did. */
  async setRemembered(on: boolean): Promise<boolean> {
    return on ? this.remember() : this.forgetAsked();
  }

  /**
   * Forgets every key of the name, as the clip ended (deleted, expired, burned): the one this
   * device keeps for it, deleted from storage, and the one this tab holds, whichever clip it was
   * held for: none opens anything the name holds yet.
   */
  forgetAllKeys() {
    const { slug } = this.session;
    const salt = this.kept?.salt ?? this.stored?.slot.salt;
    this.stored = null;
    this.drop();
    const held = this.tab.held(slug);
    if (held) this.tab.forget(slug, held.keyId);
    if (salt) void forgetStoredKey(slug, salt).catch(() => {});
  }

  /** The key this device keeps while it lasts; null otherwise. */
  private liveStored(): StoredKey | null {
    const { stored } = this;
    return stored && stored.until > Date.now() ? stored : null;
  }

  /** Whether the slot key this device keeps is the one the session's key opened through. */
  private keptOpensHeld(): boolean {
    return this.kept?.salt === this.session.state.heldKey?.opener.salt;
  }

  /** Holds the tab's new key in the tab's memory, forgetting the one this session held before. */
  private holdInTab() {
    const { state, slug } = this.session;
    const held = state.heldKey;
    const keyId = held?.keyId ?? null;
    if (this.heldKeyId !== null && this.heldKeyId !== keyId) this.tab.forget(slug, this.heldKeyId);
    this.heldKeyId = keyId;
    const alreadyHeld = this.tab.held(slug)?.key === held?.key;
    if (!held || alreadyHeld) return;
    this.tab.hold(slug, { ...held, createdAt: state.clip?.createdAt ?? null, keptAt: Date.now() });
  }

  /**
   * Names the clip made under the tab's key held for one not yet created: once that clip ends,
   * a load finding the name empty finds the key opens nothing (`opensNothing`).
   */
  private nameCreatedClip() {
    const { state, slug } = this.session;
    const held = this.tab.held(slug);
    const createdAt = state.clip?.createdAt;
    if (!createdAt || !held || held.createdAt !== null || held.key !== state.key) return;
    this.tab.hold(slug, { ...held, createdAt });
  }

  private async remember(): Promise<boolean> {
    const { state, slug } = this.session;
    const held = state.heldKey;
    if (!held) return false;
    const { kind, salt, keys } = held.opener;
    const keptAt = Date.now();
    const createdAt = state.clip?.createdAt ?? null;
    const slot = { kind, salt, unwrap: keys.unwrap };
    const stored: StoredKey = { slot, createdAt, keptAt, until: keptAt + KEPT_MS };
    try {
      await storeKey(slug, stored);
    } catch {
      state.notify((m) => m.clip.remember.cantRemember);
      return false;
    }
    // Locked out, re-encrypted through another slot or ended meanwhile: the key kept opens nothing.
    if (state.heldKey?.opener.salt !== salt || state.ended) {
      void forgetStoredKey(slug, salt).catch(() => {});
      return false;
    }
    this.stored = stored;
    this.take(stored);
    return true;
  }

  private async forgetAsked(): Promise<boolean> {
    const { kept } = this;
    if (await this.forget()) return true;
    // Still kept, and still the slot of this tab's key: the switch stays on.
    if (kept && this.session.state.heldKey?.opener.salt === kept.salt) {
      this.kept = kept;
      this.session.state.setKeyRemembered(true);
    }
    this.session.state.notify((m) => m.clip.remember.cantForget);
    return false;
  }

  /** Resolves whether the stored key is gone. */
  private async forget(): Promise<boolean> {
    const { kept } = this;
    this.drop();
    if (!kept) return true;
    if (this.stored?.slot.salt === kept.salt) this.stored = null;
    try {
      await forgetStoredKey(this.session.slug, kept.salt);
      return true;
    } catch {
      return false;
    }
  }

  private async read() {
    // Storage this browser refuses holds no key: the passphrase is asked for, as without one.
    this.stored = await loadStoredKey(this.session.slug).catch(() => null);
  }

  /** Another tab kept or forgot the key: shows whether the slot key this tab holds is kept. */
  private async sync() {
    await this.read();
    const { stored } = this;
    const held = this.session.state.heldKey;
    if (stored && held && stored.slot.salt === held.opener.salt) this.take(stored);
    else this.drop();
  }

  private take({ slot, until }: Pick<StoredKey, "slot" | "until">) {
    this.kept = { salt: slot.salt, until };
    this.session.state.setKeyRemembered(true);
  }

  private drop() {
    this.kept = null;
    this.session.state.setKeyRemembered(false);
  }
}
