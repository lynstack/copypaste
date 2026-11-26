import { type ClipLoadSeen, type KeyLock, opensNothing } from "#/entities/clip";
import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import {
  forgetStoredKey,
  forgetStoredKeyIf,
  loadStoredKey,
  lockOf,
  passphraseSource,
  type SourcedKey,
  storeKey,
  type StoredKey,
  tabKeys,
  watchStoredKey,
} from "#/shared/crypto";
import type { ClipSession } from "./clip-session";
import { LinkKey } from "./link-key";

const KEPT_MS = REMEMBERED_KEY_DAYS * 24 * 60 * 60_000;

/**
 * The clip's key, held in this tab's memory until a reload, so the page mounted again (as a
 * language switch does) opens the clip without its passphrase; and, a passphrase's key alone,
 * kept on this device when the user asks, so a reload does too, for `REMEMBERED_KEY_DAYS` from
 * when it was asked. Both are forgotten when this tab's key changes (another passphrase,
 * encryption turned off), the clip ends, or a load shows it opens nothing (`opensNothing`). A
 * secret link's key is made again from the page's link instead (`link`).
 */
export class KeyMemory {
  /**
   * What this device keeps for the clip, read when the session opens and whenever another tab
   * changes it, so unlocking with it never waits on storage while the text can be typed in.
   */
  private stored: StoredKey | null = null;
  private loading: Promise<void> = Promise.resolve();
  // The key this tab shows as kept; null while the switch is off.
  private kept: { salt: string; until: number } | null = null;
  private readonly tab = tabKeys();
  // The salt of the key this session last held in the tab's memory.
  private heldSalt: string | null = null;
  private unwatch = () => {};
  /** The secret the page's link carries, and the key it makes for the clip. */
  readonly link = new LinkKey();

  constructor(private readonly session: ClipSession) {
    session.state.onKeyChanged(() => {
      this.holdInTab();
      if (this.kept) void this.forget();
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
   * The key this device keeps, or else this tab holds, or else the page's link makes
   * (`LinkKey.keyFor`), for the clip whose key `lock` names (null: a plain clip, which has none);
   * null: none. A device keeps a passphrase's key alone.
   */
  keyAtHandFor(lock: KeyLock | null): SourcedKey | null {
    if (!lock) return null;
    const { stored } = this;
    const { salt } = lock;
    const storedFits = stored?.salt === salt && stored.until > Date.now();
    if (stored && storedFits && lock.kind === "passphrase") {
      return {
        key: stored.key,
        salt,
        source: passphraseSource(lock.kdfIterations),
      };
    }
    const held = this.tab.held(this.session.slug);
    if (held?.salt === salt) return { key: held.key, salt, source: held.source };
    return this.link.keyFor(lock);
  }

  /** Takes the key `keyAtHandFor` finds for the clip `lock` names, if any. */
  restore(lock: KeyLock) {
    const { state } = this.session;
    if (state.key) return;
    const atHand = this.keyAtHandFor(lock);
    if (!atHand) return;
    state.setKey(atHand);
    if (this.stored?.key === atHand.key) this.take(this.stored);
  }

  /**
   * Whether this tab holds the key the page's link's secret makes: a page of the tab turned a
   * secret link on with it, for a clip not created yet, or opened the clip with it.
   */
  get holdsLinkKey(): boolean {
    const source = this.tab.held(this.session.slug)?.source;
    return source?.kind === "link" && source.secret === this.link.secret;
  }

  /**
   * The name holds no clip, by a load `forgetKeysOpeningNothing` took: takes the key this tab
   * still holds for it, which a page of it encrypted the name under before any clip was made, so
   * words typed here are saved under it, as there.
   */
  takeHeldForNew() {
    const held = this.tab.held(this.session.slug);
    if (held) this.restore(lockOf(held.salt, held.source));
  }

  /**
   * Forgets each key `load` shows opens nothing (`opensNothing`): the one read from this device's
   * storage, the one this tab holds, and those kept in this device's storage, which it deletes.
   */
  forgetKeysOpeningNothing(load: ClipLoadSeen) {
    const { slug } = this.session;
    if (this.stored && opensNothing(this.stored, load)) this.stored = null;
    const held = this.tab.held(slug);
    if (held && opensNothing(held, load)) this.tab.forget(slug, held.salt);
    // Nothing is kept for a browser that refuses storage.
    void forgetStoredKeyIf(slug, (stored) => opensNothing(stored, load)).catch(() => {});
  }

  /** Keeps the tab's key on this device, or forgets it; resolves whether it did, saying why not. */
  async setRemembered(on: boolean): Promise<boolean> {
    return on ? this.remember() : this.forgetAsked();
  }

  /**
   * Forgets every key of the name, as the clip ended (deleted, expired, burned): the one this
   * device keeps for it, deleted from storage, and the one this tab holds, whichever clip it was
   * held for: none opens anything the name holds yet.
   */
  forgetAllKeys() {
    const { state, slug } = this.session;
    const salt = this.kept?.salt ?? state.clip?.salt;
    this.stored = null;
    this.drop();
    const held = this.tab.held(slug);
    if (held) this.tab.forget(slug, held.salt);
    if (salt) void forgetStoredKey(slug, salt).catch(() => {});
  }

  /** Holds the tab's new key in the tab's memory, forgetting the one this session held before. */
  private holdInTab() {
    const { state, slug } = this.session;
    const held = state.sourcedKey;
    const salt = held?.salt ?? null;
    if (this.heldSalt !== null && this.heldSalt !== salt) this.tab.forget(slug, this.heldSalt);
    this.heldSalt = salt;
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
    const { key, salt } = state;
    if (!key || !salt) return false;
    const keptAt = Date.now();
    const createdAt = state.clip?.createdAt ?? null;
    const stored = { key, salt, createdAt, keptAt, until: keptAt + KEPT_MS };
    try {
      await storeKey(slug, stored);
    } catch {
      state.notify((m) => m.clip.remember.cantRemember);
      return false;
    }
    // Locked out, re-encrypted or ended meanwhile: the key kept opens nothing.
    if (state.key !== key || state.ended) {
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
    // Still kept, and still this tab's key: the switch stays on.
    if (kept && this.session.state.salt === kept.salt) this.take(kept);
    this.session.state.notify((m) => m.clip.remember.cantForget);
    return false;
  }

  /** Resolves whether the stored key is gone. */
  private async forget(): Promise<boolean> {
    const { kept } = this;
    this.drop();
    if (!kept) return true;
    if (this.stored?.salt === kept.salt) this.stored = null;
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

  /** Another tab kept or forgot the key: shows whether the one this tab holds is kept. */
  private async sync() {
    await this.read();
    const { stored } = this;
    const { state } = this.session;
    if (stored && state.key && stored.salt === state.salt) this.take(stored);
    else this.drop();
  }

  private take({ salt, until }: Pick<StoredKey, "salt" | "until">) {
    this.kept = { salt, until };
    this.session.state.setKeyRemembered(true);
  }

  private drop() {
    this.kept = null;
    this.session.state.setKeyRemembered(false);
  }
}
