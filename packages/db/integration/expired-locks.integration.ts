import { describe, expect, it, vi } from "vitest";
import { makeClip, session, sql, waitsOnLock, type Session } from "./live-db.ts";

/**
 * A clip kept while in use whose window ends `ms` from now, on the database's clock: written to
 * the row, as no write of the API sets a window that short.
 */
async function keptClipEndingIn(ms: number) {
  const clipId = await makeClip({ expiresAt: "null", keptDays: 7 });
  await sql`
    update copypaste.clips set expires_at = clock_timestamp() + ${`${ms} milliseconds`}::interval
    where id = ${clipId}`;
  return clipId;
}

/** Waits until the database's own clock is past the clip's expiry. */
const untilExpired = (clipId: string) =>
  vi.waitFor(
    async () => {
      const [row] = await sql<{ expired: boolean }[]>`
        select clock_timestamp() > expires_at as expired from copypaste.clips where id = ${clipId}`;
      expect(row?.expired).toBe(true);
    },
    { timeout: 5_000, interval: 50 },
  );

describe("a write that waited on the lock past the clip's expiry", () => {
  // The other only locked the row and let it go, as a refused write does: nothing tells
  // Postgres to read the row again, so the write must check the clock once it holds the lock.
  it.each([
    [
      "a change (update_clip_at_version)",
      (run: Session["run"], clipId: string) =>
        run<{ r: unknown }[]>`
          select copypaste.update_clip_at_version(
            ${clipId}, 1, ${sql.json({ content: "late" })}, null) as r`.then(([row]) => row?.r),
      null,
    ],
    [
      "a reveal (burn_on_reveal)",
      (run: Session["run"], clipId: string) =>
        run<{ r: unknown }[]>`select copypaste.burn_on_reveal(${clipId}, null, now()) as r`.then(
          ([row]) => row?.r,
          (err: { code?: string; hint?: string }) => `${err.code} ${err.hint}`,
        ),
      "PT409 notFound",
    ],
    [
      "a deletion (delete_clip_as_authorized)",
      (run: Session["run"], clipId: string) =>
        run<{ r: { status: string } }[]>`
          select copypaste.delete_clip_as_authorized(${clipId}, false, null, now()) as r`.then(
          ([row]) => row?.r.status,
        ),
      "gone",
    ],
  ])("is refused as gone: %s", async (_, write, gone) => {
    const clipId = await keptClipEndingIn(1_500);
    const holder = await session();
    const writer = await session();
    await holder.run`select 1 from copypaste.clips where id = ${clipId} for update`;
    const waiting = write(writer.run, clipId);
    await waitsOnLock(writer.pid, waiting);
    await untilExpired(clipId);
    await holder.rollback();
    expect(await waiting).toEqual(gone);
    await writer.commit();
    // Not brought back: its window was not renewed by a write that committed.
    const [row] = await sql<{ expired: boolean; content: string }[]>`
      select expires_at < now() as expired, content from copypaste.clips where id = ${clipId}`;
    expect(row).toEqual({ expired: true, content: "" });
  });
});
