import { generateMemorableSlug } from "@copypaste/core/slug";
import {
  api,
  ApiError,
  sendUntilAnswered,
  type ClipSaveResponse,
  type SaveClipRequest,
} from "#/shared/api";
import { ShownError } from "#/shared/i18n";

/**
 * A new clip's create, under the name it is to take, its body made for that name: a clip's slots
 * are bound to its name (`NewKeyedClip.bodyFor`).
 */
export type NewClipAttempt = { slug: string; bodyFor: (slug: string) => Promise<SaveClipRequest> };

const MAX_NAMES = 3;

/**
 * Creates `attempt`'s clip and returns the name it took. Each name's create, its body made once
 * for it, is retried while its response may be lost (`sendUntilAnswered`), and the server responds
 * to a retry as it did to the first; while names are taken it writes a fresh one into
 * `attempt.slug` and sends a new create. `retrying` is told while a retry waits.
 */
export async function createUnderFreeName(
  attempt: NewClipAttempt,
  { retrying }: { retrying?: (waiting: boolean) => void } = {},
): Promise<{ slug: string; saved: ClipSaveResponse }> {
  for (let tries = 0; tries < MAX_NAMES; tries++) {
    try {
      const { slug } = attempt;
      const body = { ...(await attempt.bodyFor(slug)), createOnly: true };
      const saved = await sendUntilAnswered(
        (idempotencyKey) => api.save(slug, body, { idempotencyKey }),
        { retrying },
      );
      return { slug, saved };
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "nameTaken")) throw err;
      attempt.slug = generateMemorableSlug();
    }
  }
  throw new ShownError((m) => m.common.noFreeName);
}
