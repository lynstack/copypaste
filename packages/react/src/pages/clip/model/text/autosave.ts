import { backoffDelay, guardLeaving } from "#/shared/lib";

/**
 * Autosave progress. "idle": nothing to save, or saving stopped. "held": edits kept unsaved, with
 * no retry of their own ("hold").
 * "pending": edits wait for the debounce, for an `after` to settle, or for the save after one
 * that committed while more were typed. "saving": a save runs. "saved": the last one held every
 * edit. "error": a failed save waits to retry.
 */
export type SaveState = "idle" | "held" | "pending" | "saving" | "saved" | "error";

/**
 * What to do after a failed save: keep the changes and try again later (no sooner than
 * `retryAfterMs`, when the server asked); keep them unsaved without retrying ("hold": the next
 * edit, `retryNow` or the editor closing tries again); save them once `after` settles, nothing
 * having gone wrong; or give up.
 */
export type SaveFailure =
  "retry" | { retryAfterMs: number } | "hold" | { after: Promise<unknown> } | "stop";

export type AutosaveOptions = {
  /**
   * Saves the editor's current content. `keepalive` is set when the page may be going away;
   * `editorClosed` once the editor has closed and this save carries its last edits.
   */
  save: (opts: { keepalive: boolean; editorClosed: boolean }) => Promise<void>;
  onError: (err: unknown) => SaveFailure;
  /**
   * Sends the current content at once, outside the one-at-a-time order, with keepalive. Used when
   * the page is hidden while a save runs: the page may be frozen before that save returns.
   */
  saveAlongside?: () => Promise<void>;
  /** Called after every save attempt, once no save is in flight. */
  onSettled?: () => void;
  onState?: (state: SaveState) => void;
};

/** How long after the last edit a save goes out. */
export const SAVE_DEBOUNCE_MS = 600;
/** How long a failed save waits before it is retried (see `backoffDelay`), unless asked longer. */
export const RETRY_BACKOFF = { baseMs: 2_000, maxMs: 30_000 };
/** The longest a server's `retryAfterMs` holds saves back; longer would leave text unsaved. */
export const RETRY_AFTER_MAX_MS = 5 * 60_000;

/**
 * Debounced autosave, one save at a time. Failures to retry back off (and retry when back
 * online), and no save goes out before a server's `retryAfterMs` but one from a page that is
 * going away. Pending edits flush on hide, pagehide and `close`, and closing the tab with them
 * asks first, also after the editor closed, until its last edits are saved or given up.
 */
export class Autosave {
  private current: SaveState = "idle";
  private dirty = false;
  private failed = false;
  private inFlight: Promise<void> | null = null;
  // A `saveAlongside` request; the next save waits for it, so it can't commit after newer text.
  private alongside: Promise<void> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private closed = false;
  // No save before this time (ms since epoch): the server asked to wait.
  private notBefore = 0;
  private stopped = false;
  // Work that may still save the edits, outside a save (see `holdWhile`).
  private holds = 0;
  // Removes the page listeners; they stay while a closed editor's last edits are unsaved.
  private detachListeners: (() => void) | null = null;

  constructor(private readonly options: AutosaveOptions) {}

  get state() {
    return this.current;
  }

  /** The editor is open (again: a host such as Next.js hides a page in React's `<Activity>`). */
  open() {
    this.closed = false;
    this.listen();
  }

  /** The editor closed: what's left is saved instead of dropped. */
  close() {
    this.closed = true;
    this.clearTimers();
    if (this.dirty && !this.stopped) void this.flush(true);
    this.detachIfClosedAndSaved();
  }

  /**
   * Whether the editor has closed, or React's `<Activity>` hid it (a hidden browser tab is not
   * closed); its saves are then its last edits.
   */
  isClosed() {
    return this.closed;
  }

  flush(keepalive = false): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const wait = this.notBefore - Date.now();
    // A page going away gets one last try; otherwise edits wait and go out together.
    if (wait > 0 && !keepalive && !this.inFlight) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
      this.retryTimer ??= setTimeout(() => {
        this.retryTimer = null;
        void this.flush();
      }, wait);
      return Promise.resolve();
    }
    this.clearTimers();
    if (this.inFlight) {
      // Let the running save finish, then save whatever changed since.
      return this.inFlight.then(() => (this.dirty ? this.flush(keepalive) : undefined));
    }
    if (!this.dirty) return Promise.resolve();

    this.dirty = false;
    const run = this.attempt(keepalive).finally(() => {
      this.inFlight = null;
      this.detachIfClosedAndSaved();
      this.options.onSettled?.();
    });
    this.inFlight = run;
    // Told once the save is in flight: who hears "saving" still finds it pending.
    this.setState("saving");
    return run;
  }

  /**
   * Whether this autosave still owes or runs a save: an edit marked and not yet sent, a save in
   * flight, a failed one to retry, or `holdWhile` work unsettled. Unlike `ClipText.unsaved`, which
   * compares the doc with the server's responses, it knows nothing of the text itself.
   */
  hasPendingSaves() {
    return this.dirty || this.inFlight !== null || this.failed || this.holds > 0;
  }

  /** Records an edit and schedules a save. */
  markDirty() {
    if (this.stopped) return;
    this.listen();
    this.dirty = true;
    if (!this.failed) this.setState("pending");
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.flush(), SAVE_DEBOUNCE_MS);
  }

  /** Saves now, even without an edit (e.g. to create the clip before attaching files). */
  saveNow() {
    if (this.stopped) return Promise.resolve();
    this.dirty = true;
    // The user asked for it: try now, even if the server asked to wait.
    this.notBefore = 0;
    return this.flush();
  }

  /** Retries failed or held edits now, as the user asked, even if the server asked to wait. */
  retryNow() {
    this.notBefore = 0;
    return this.flush();
  }

  /** Saves again after `stop`, as when a deletion was refused; `dirty`: edits wait to be saved. */
  resume(dirty: boolean) {
    this.stopped = false;
    if (dirty) this.markDirty();
  }

  /** Stops saving (the clip expired or was deleted) and drops pending edits. */
  stop() {
    this.stopped = true;
    this.dirty = false;
    this.failed = false;
    this.clearTimers();
    this.setState("idle");
    this.detachIfClosedAndSaved();
  }

  /**
   * Counts `work` that may still save the edits (e.g. a check before saving them again) as
   * unsaved changes until it settles, so a closed editor keeps its page listeners meanwhile.
   */
  holdWhile(work: Promise<unknown>) {
    this.listen();
    this.holds++;
    const release = () => {
      this.holds--;
      this.detachIfClosedAndSaved();
    };
    void work.then(release, release);
  }

  private async attempt(keepalive: boolean) {
    try {
      await this.alongside;
      await this.options.save({ keepalive, editorClosed: this.closed });
      this.attempts = 0;
      this.notBefore = 0;
      this.failed = false;
      this.setState(this.dirty ? "pending" : "saved");
    } catch (err) {
      const failure = this.options.onError(err);
      if (failure === "stop" || this.stopped) {
        this.failed = false;
        this.setState("idle");
        return;
      }
      if (typeof failure === "object" && "after" in failure) {
        this.dirty = true;
        this.failed = false;
        this.setState("pending");
        void failure.after.then(() => this.flush());
        return;
      }
      if (failure === "hold") {
        this.dirty = true;
        this.failed = false;
        this.setState("held");
        return;
      }
      this.dirty = true;
      this.failed = true;
      this.setState("error");
      const backoff = backoffDelay(this.attempts++, RETRY_BACKOFF);
      const asked = failure === "retry" ? 0 : Math.min(failure.retryAfterMs, RETRY_AFTER_MAX_MS);
      this.notBefore = Date.now() + asked;
      this.retryTimer = setTimeout(() => void this.flush(), Math.max(backoff, asked));
    }
  }

  /** Listens to the page while the editor is open, and after it closes until its edits settle. */
  private listen() {
    if (this.detachListeners) return;
    const flushIfDirty = () => {
      if (!this.dirty) return;
      if (this.inFlight && this.options.saveAlongside) {
        // Best effort for a page that may never run again; the save queued below still runs
        // if it does, so a failure here changes nothing.
        const sent = this.options.saveAlongside().catch(() => {});
        this.alongside = sent;
        void sent.then(() => {
          if (this.alongside === sent) this.alongside = null;
        });
      }
      void this.flush(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushIfDirty();
    };
    const onOnline = () => {
      if (this.dirty) void this.flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushIfDirty);
    window.addEventListener("online", onOnline);
    const releaseGuard = guardLeaving(() => this.hasPendingSaves());
    this.detachListeners = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushIfDirty);
      window.removeEventListener("online", onOnline);
      releaseGuard();
      this.detachListeners = null;
    };
  }

  private detachIfClosedAndSaved() {
    if (this.closed && !this.hasPendingSaves()) this.detachListeners?.();
  }

  private clearTimers() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.debounceTimer = this.retryTimer = null;
  }

  private setState(state: SaveState) {
    this.current = state;
    this.options.onState?.(state);
  }
}
