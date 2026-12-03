import { api, ApiError } from "#/shared/api";
import type { ClipSession } from "./clip-session";

/** How long to wait before asking again whether a clip whose countdown ended is gone. */
const EXPIRY_RECHECK_MS = 5_000;

/** Ends the clip when its countdown reaches zero, once the server confirms it is gone. */
export class ExpiryCheck {
  /** The expiry being checked with the server; the countdown repeats while the check runs. */
  private checking: string | null = null;
  private recheck: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly session: ClipSession) {}

  /**
   * The countdown reached zero: ends the clip once the server says it is gone. The device's clock
   * may be off, or another device may have just extended it.
   */
  async confirm() {
    const { session } = this;
    const { state } = session;
    const at = state.expiryShown;
    if (!at || this.checking === at) return;
    this.checking = at;
    try {
      const { clip } = await api.get(session.slug);
      if ("sealed" in clip || "locked" in clip || clip.createdAt !== state.clip?.createdAt) {
        // Sealed or locked since, or made again under the name: the loader shows it as it shows
        // any change.
        void session.loader.reload();
      } else {
        // In the queue, so no save's response is applied between; an older read changes nothing.
        void state.serialize(async () => {
          if (state.isOlderThanShown(clip)) return;
          state.patchClip({ expiresAt: clip.expiresAt, version: clip.version });
        });
      }
    } catch (err) {
      if (err instanceof ApiError && err.clipGone) {
        session.end((m) => m.clip.ended.expired);
        return;
      }
    }
    // Still there (or unreachable): look again in a moment, if the countdown still says zero.
    this.recheck = setTimeout(() => {
      if (this.checking === at) this.checking = null;
    }, EXPIRY_RECHECK_MS);
  }

  close() {
    clearTimeout(this.recheck);
  }
}
