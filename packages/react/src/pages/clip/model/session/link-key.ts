import { type ClipKeyLock, clipKeys, type HeldKey } from "#/entities/clip";

/** The key the link's secret opened, by the clip key it is of. */
type Opened = { secret: string; keyId: string; held: HeldKey | null };

/**
 * The secret the page's link carries after the clip's name (`#name.k1<secret>`), and the clip key
 * it opens through one of the clip's link slots, opened once per clip key (`openFor`). Held in
 * memory alone, as the address bar holds the secret.
 */
export class LinkKey {
  private opened: Opened | null = null;
  private current: string | null = null;

  constructor(private readonly slug: string) {}

  /** The link's secret; null when the link carries none. */
  get secret(): string | null {
    return this.current;
  }

  /**
   * The link now carries `secret` (null: none): whether it changed. A change forgets the key the
   * secret before opened.
   */
  follow(secret: string | null): boolean {
    if (secret === this.current) return false;
    this.current = secret;
    this.opened = null;
    return true;
  }

  /**
   * The clip key `lock` names that the link's secret opens through one of its link slots; null
   * when the link carries none, or it opens none of them (another clip's, a slot removed, cut
   * short). A key opened already for the same secret and clip key is given again.
   */
  async openFor(lock: ClipKeyLock | null): Promise<HeldKey | null> {
    const secret = this.current;
    if (secret === null || !lock) return null;
    const { opened } = this;
    if (opened?.secret === secret && opened.keyId === lock.keyId) {
      return opened.held && { ...opened.held, slots: lock.slots };
    }
    const found = await clipKeys
      .openWithLinkSecret(this.slug, lock.keyId, lock.slots, secret)
      .catch(() => null);
    const held = found && { ...found.key, opener: found.opener, slots: lock.slots };
    // The link moved on meanwhile: what this opened is for a secret no longer shown.
    if (this.current === secret) this.opened = { secret, keyId: lock.keyId, held };
    return held;
  }
}
