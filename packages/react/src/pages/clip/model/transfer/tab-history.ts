"use client";

import { MAX_HISTORY, type HistoryClip, type HistoryItem } from "./transfer-history";

/** Where a tab's history is kept, which the tests replace. */
export type HistoryStore = {
  load: (clip: HistoryClip) => Promise<HistoryItem[]>;
  /**
   * Resolves whether it kept them (none: the history removed); what it didn't lives in this tab
   * alone.
   */
  save: (clip: HistoryClip, items: readonly HistoryItem[]) => Promise<boolean>;
  /** Calls `changed` each time another tab changes what is kept for `slug`; returns a stop. */
  watch: (slug: string, changed: () => void) => () => void;
};

const newest = (items: readonly HistoryItem[]) => items.slice(-MAX_HISTORY);

/**
 * The history of one clip name's transfers in this tab: the clip it is for (`showing`), loaded
 * from where it is kept, and loaded again as another tab changes it; each transfer of that clip
 * that ended added once, and kept with what is kept already. Another clip under the name, or
 * another key, has a history of its own.
 */
export class TabHistory {
  private clip: HistoryClip | null = null;
  private items: readonly HistoryItem[] = [];
  /** Ids recorded, so a transfer is added once whatever repeats its end. */
  private readonly recorded = new Set<string>();
  /** Ids recorded here and not kept yet: a load in the meantime doesn't bring them. */
  private readonly unkept = new Set<string>();
  private loads = 0;
  /** What is kept is changed one write after another, so none lands under an older one. */
  private writes: Promise<void> = Promise.resolve();
  /** Stops `store.watch`, which runs while a page shows the clip; null while none does. */
  private unwatch: (() => void) | null = null;

  constructor(
    private readonly store: HistoryStore,
    private readonly changed: () => void,
  ) {}

  /** The transfers that ended, oldest first, the newest `MAX_HISTORY`. */
  get list(): readonly HistoryItem[] {
    return this.items;
  }

  /**
   * The page shows `clip`: its history is loaded, unless it is the one shown already, which is
   * kept again until its new `until` where that moved.
   */
  async showing(clip: HistoryClip): Promise<void> {
    const before = this.clip;
    const same =
      before?.createdAt === clip.createdAt &&
      before.encrypted === clip.encrypted &&
      before.key?.keyId === clip.key?.keyId;
    this.clip = clip;
    // Shown again after no page did: what another tab changed meanwhile is loaded below.
    const missed = this.unwatch === null;
    this.unwatch ??= this.store.watch(clip.slug, () => void this.reload());
    if (same) {
      if (before.until !== clip.until) this.keep(clip, null);
      if (missed) await this.reload();
      return;
    }
    this.items = [];
    this.changed();
    await this.reload();
  }

  /** No page shows the clip now: another tab's changes are loaded once one does again. */
  hidden() {
    this.unwatch?.();
    this.unwatch = null;
  }

  /**
   * The transfer of `item` ended, on the clip `createdAt`: it joins the history of that clip if
   * the page shows it still, once, and is kept with what is kept already.
   */
  record(item: HistoryItem, createdAt: string) {
    const clip = this.clip;
    if (this.recorded.has(item.id) || clip?.createdAt !== createdAt) return;
    this.recorded.add(item.id);
    this.unkept.add(item.id);
    this.items = newest([...this.items, item]);
    this.keep(clip, item);
    this.changed();
  }

  /** Forgets the history, here and where it is kept, and what a load in flight would bring. */
  clear() {
    this.loads++;
    this.items = [];
    const clip = this.clip;
    // Kept as none, which removes nothing a newer clip under the name keeps.
    if (clip) this.write(async () => void (await this.store.save(clip, [])));
    this.changed();
  }

  /** Loads what is kept for the clip shown, with what was recorded here and isn't kept yet. */
  private async reload() {
    const clip = this.clip;
    if (!clip) return;
    const load = ++this.loads;
    const loaded = await this.store.load(clip);
    // Another clip, or key, was shown meanwhile, the history cleared, or loaded again.
    if (load !== this.loads) return;
    const kept = new Set(loaded.map((item) => item.id));
    const unkept = this.items.filter((item) => this.unkept.has(item.id) && !kept.has(item.id));
    this.items = newest([...loaded, ...unkept]);
    this.changed();
  }

  /**
   * Keeps `clip`'s history as kept now, with `item` added (null: none), until `clip.until`; then,
   * after the writes queued meanwhile, loads it again: a load begun before read what was kept.
   */
  private keep(clip: HistoryClip, item: HistoryItem | null) {
    this.write(async () => {
      const kept = await this.store.load(clip);
      const items = item && !kept.some((k) => k.id === item.id) ? [...kept, item] : kept;
      const saved = items.length > 0 && (await this.store.save(clip, items));
      // Not kept: it lives in this tab alone, still shown.
      if (!item || !saved) return;
      this.unkept.delete(item.id);
      this.write(() => this.reload());
    });
  }

  private write(change: () => Promise<void>) {
    this.writes = this.writes.then(change);
  }
}
