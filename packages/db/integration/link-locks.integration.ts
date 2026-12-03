import type { LinkKind } from "@copypaste/core/access";
import { MAX_CLIP_LINKS_OF_A_KIND } from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { makeClip, session, sql, waitsOnLock, type Session } from "./live-db.ts";

/**
 * The channels a write returns (`announce_on`, channel_subject_of) are read under the clip's lock,
 * as ./row-locks.integration.ts checks locks: a write that waited on a read link's removal returns
 * the clip as that removal left it, the channels its devices then move to, never as it was when
 * the write began.
 */

type Subject = { clip_links: { link_id: string; kind: string }[] };
type Answer = { r: { announce_on: Subject } }[];

/** A link as a device gives one, of `kind`, for an unencrypted clip, new each call. */
const newLink = (kind: LinkKind) => ({
  link_id: crypto.randomUUID(),
  kind,
  token_hash: crypto.randomUUID().replaceAll("-", "").repeat(2),
  secret: "AbC_-9xyzXYZ0123456789",
});

/** Gives the clip a link of `kind` (add_clip_link_as_authorized), committed: its id. */
async function giveLink(clipId: string, kind: LinkKind): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    select copypaste.add_clip_link_as_authorized(
      ${clipId}, false, null, ${sql.json(newLink(kind))}, ${MAX_CLIP_LINKS_OF_A_KIND}
    )
      ->> 'link_id' as id`;
  if (!row) throw new Error("No link given");
  return row.id;
}

/**
 * A pending upload of the clip within its deadline, and a copy a confirmation began of it
 * (`copyPath`), its tombstone queued and not yet due.
 */
async function pendingUpload(clipId: string) {
  const fileId = crypto.randomUUID();
  const copyPath = `${clipId}/${fileId}.${crypto.randomUUID()}`;
  await sql`
    insert into copypaste.clip_files (id, clip_id, storage_path, name, mime, size, confirm_by)
    values (${fileId}, ${clipId}, ${`${clipId}/${fileId}`}, 'f', 'text/plain', 5,
            now() + interval '1 minute')`;
  await sql`insert into copypaste.storage_gc values (${copyPath}, now() + interval '1 hour')`;
  return { fileId, copyPath };
}

/** The clip's write link, and its pending upload with a copy begun of it. */
type Made = { writeLink: string; fileId: string; copyPath: string };

/** Each write a read link's removal can move the channels under, run on the clip `clipId`. */
const WRITES: Record<string, (run: Session["run"], clipId: string, made: Made) => Promise<Answer>> =
  {
    "a delete": (run, clipId) =>
      run<Answer>`select copypaste.delete_clip_as_authorized(${clipId}, false, null, now()) as r`,
    "another link turned off": (run, clipId, { writeLink }) =>
      run<Answer>`
        select copypaste.remove_clip_link_as_authorized(${clipId}, false, null, ${writeLink}) as r`,
    "a link given": (run, clipId) =>
      run<Answer>`
        select copypaste.add_clip_link_as_authorized(
          ${clipId}, false, null, ${sql.json(newLink("write"))}, ${MAX_CLIP_LINKS_OF_A_KIND}
        ) as r`,
    "a file removed": (run, clipId, { fileId }) =>
      run<Answer>`
        select copypaste.remove_clip_file_as_authorized(${clipId}, false, null, ${fileId}) as r`,
    "a file confirmed": (run, clipId, { fileId, copyPath }) =>
      run<Answer>`
        select copypaste.confirm_clip_file_as_authorized(
          ${clipId}, false, null, ${fileId}, ${copyPath}, 5, 7
        ) as r`,
  };

describe("a write waiting on a read link turned off", () => {
  it.each(Object.entries(WRITES))(
    "returns, for %s, the clip as the link left it",
    async (_, write) => {
      const clipId = await makeClip();
      const readLink = await giveLink(clipId, "read");
      const writeLink = await giveLink(clipId, "write");
      const made = { writeLink, ...(await pendingUpload(clipId)) };
      const turningOff = await session();
      const writer = await session();
      await turningOff.run`
      select copypaste.remove_clip_link_as_authorized(${clipId}, false, null, ${readLink})`;
      const waiting = write(writer.run, clipId, made);
      await waitsOnLock(writer.pid, waiting);
      await turningOff.commit();
      const [row] = await waiting;
      await writer.commit();
      // The clip's links as the removal left them, before the write's own change.
      expect(row?.r.announce_on.clip_links).toEqual([{ link_id: writeLink, kind: "write" }]);
    },
  );
});
