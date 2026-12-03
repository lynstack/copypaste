import type { DraftDoc } from "./clip-text.types";
import { sealItem } from "./sealed-copy";
import type { SealedDraft } from "./unsaved-draft";
import type { ClipSession } from "../session/clip-session";

/** How long after a change the doc is sealed again, as the autosave waits after typing. */
export const SEAL_DEBOUNCE_MS = 600;

type Hooks = {
  /** The doc the session would keep now; null for none. */
  doc(): DraftDoc | null;
  /** A seal ended as the latest, so the draft to write changed. */
  sealed(): void;
};

/**
 * Seals the doc a session would keep under the tab's key, ahead of a hide: the page may be frozen
 * the moment it is hidden, too soon to seal anything then.
 */
export class DraftSealer {
  private latest: SealedDraft | null = null;
  // Counts seals begun and forgets, so a seal that ends after either is dropped.
  private seals = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly session: ClipSession,
    private readonly hooks: Hooks,
  ) {}

  /** The doc as last sealed; null before the first seal ends. */
  get draft() {
    return this.latest;
  }

  /** Seals again once changes pause. */
  later() {
    this.cancel();
    this.timer = setTimeout(() => void this.now(), SEAL_DEBOUNCE_MS);
  }

  /**
   * Seals again now, under the session's `draftKey`; without one, nothing. With no doc to keep, the
   * latest seal becomes null.
   */
  async now() {
    this.cancel();
    const { draftKey } = this.session.state.encryption;
    if (!draftKey) return;
    const run = ++this.seals;
    const doc = this.hooks.doc();
    const { key, lock } = draftKey;
    // One that failed keeps the seal before it: older text beats none for a discarded tab.
    const sealed = doc && (await sealItem(key, lock, { doc }).catch(() => undefined));
    if (run !== this.seals || sealed === undefined) return;
    this.latest = sealed;
    this.hooks.sealed();
  }

  /** No doc is held any more: forgets the latest seal, and drops any still sealing. */
  forget() {
    this.seals++;
    this.latest = null;
  }

  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
