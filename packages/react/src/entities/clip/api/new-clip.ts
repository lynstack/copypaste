import { generateMemorableSlug } from "@copypaste/core/slug";
import {
  api,
  ApiError,
  sendUntilAnswered,
  type ClipSaveResponse,
  type SaveClipRequest,
} from "#/shared/api";
import { ShownError } from "#/shared/i18n";

/** A new clip's create, under the name it is to take. */
export type NewClipAttempt = { slug: string; body: SaveClipRequest };

const MAX_NAMES = 3;

/**
 * Creates `attempt`'s clip and answers with the name it took. Each name's create goes again
 * while its answer may be lost (`sendUntilAnswered`), which the server answers as it did; while
 * names are taken it writes a fresh one into `attempt.slug`. `retrying` is told while it waits to
 * go again.
 */
export async function createUnderFreeName(
  attempt: NewClipAttempt,
  { retrying }: { retrying?: (waiting: boolean) => void } = {},
): Promise<{ slug: string; saved: ClipSaveResponse }> {
  for (let tries = 0; tries < MAX_NAMES; tries++) {
    try {
      const { slug } = attempt;
      const body = { ...attempt.body, createOnly: true };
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
