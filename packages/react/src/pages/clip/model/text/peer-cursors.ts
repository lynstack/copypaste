import { siteLimits } from "#/shared/api";
import type { Cursor } from "#/shared/crdt";

/** Another device's caret in the text, by its presence key. */
type PeerCursor = Cursor & { key: string; movedAt: number };

const NONE: readonly PeerCursor[] = [];

/** The other devices' carets, for the editor to show; an external store React subscribes to. */
export class PeerCursors {
  private list: readonly PeerCursor[] = NONE;
  // The devices last seen on the channel.
  private present: ReadonlySet<string> = new Set();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.list;

  /**
   * The device `key`'s caret moved to `cursor`; null: it left the text. Kept for a device not
   * listed yet, whose caret can arrive before its presence; the oldest go past the site's device
   * limit, none while the tab knows no limits.
   */
  set(key: string, cursor: Cursor | null, now = Date.now()) {
    const others = this.list.filter((c) => c.key !== key);
    const next = cursor ? [...others, { key, ...cursor, movedAt: now }] : others;
    const maxDevices = siteLimits.get()?.maxLiveDevices;
    this.update(maxDevices === undefined ? next : next.slice(-maxDevices));
  }

  /**
   * The devices on the channel are `keys`: forgets the carets of those seen on it before and gone
   * now. A caret of a device never seen on it stays, as its presence may arrive after it.
   */
  forgetDevicesGone(keys: ReadonlySet<string>) {
    const before = this.present;
    const left = (key: string) => before.has(key) && !keys.has(key);
    this.present = keys;
    const kept = this.list.filter((c) => !left(c.key));
    if (kept.length !== this.list.length) this.update(kept);
  }

  /** Forgets every caret, as when the text they point into is replaced. */
  clear() {
    if (this.list.length) this.update(NONE);
  }

  private update(list: readonly PeerCursor[]) {
    this.list = list;
    for (const listener of this.listeners) listener();
  }
}
