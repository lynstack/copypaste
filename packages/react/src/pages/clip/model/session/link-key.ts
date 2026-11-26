import { type KeyLock, keyLockOf, opensKeyCheck } from "#/entities/clip";
import type { ClipGetResponse } from "#/shared/api";
import { importLinkKey, type SourcedKey } from "#/shared/crypto";

/** The key the link's secret made for a clip under a link's key, by the clip's salt. */
type Made = {
  secret: string;
  salt: string;
  key: CryptoKey;
  /** Whether it opened the clip's key check; null while none was tried (a clip not sealed). */
  opensCheck: boolean | null;
};

/**
 * The secret the page's link carries after the clip's name (`#name.k1<secret>`), and the key it
 * makes for the clip under a link's key, made once its salt is known (`take`). Held in memory
 * alone, as the address bar holds the secret.
 */
export class LinkKey {
  private made: Made | null = null;
  private current: string | null = null;

  /** The link's secret; null when the link carries none. */
  get secret(): string | null {
    return this.current;
  }

  /**
   * The link now carries `secret` (null: none): whether it changed. A change forgets the key made
   * from the secret before.
   */
  follow(secret: string | null): boolean {
    if (secret === this.current) return false;
    this.current = secret;
    this.made = null;
    return true;
  }

  /**
   * Makes the key the link's secret makes for `clip`, when the clip is under a link's key; for a
   * sealed one, tries it on its key check, so a wrong key is never offered for a reveal.
   */
  async take(clip: ClipGetResponse["clip"]) {
    const secret = this.current;
    const lock = keyLockOf(clip);
    if (secret === null || lock?.kind !== "link") return;
    const sealed = "sealed" in clip ? clip : null;
    const { made } = this;
    const madeAlready = made?.secret === secret && made.salt === lock.salt;
    if (madeAlready && (made.opensCheck !== null || !sealed)) return;
    const key = madeAlready ? made.key : await importLinkKey(secret, lock.salt);
    const opensCheck = sealed?.keyCheck ? await opensKeyCheck(key, sealed.keyCheck) : null;
    // The link moved on meanwhile: what this made is for a secret no longer shown.
    if (this.current === secret) this.made = { secret, salt: lock.salt, key, opensCheck };
  }

  /**
   * The key `take` made for the clip whose key `lock` names, with its source; null when the link
   * made none for it, or made one its key check refused.
   */
  keyFor(lock: KeyLock | null): SourcedKey | null {
    const { made } = this;
    const fits = lock?.kind === "link" && made?.salt === lock.salt && made.opensCheck !== false;
    if (!fits) return null;
    return { key: made.key, salt: made.salt, source: { kind: "link", secret: made.secret } };
  }
}
