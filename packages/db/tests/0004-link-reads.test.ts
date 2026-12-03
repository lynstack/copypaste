import { describe, expect, it } from "vitest";
import {
  addLink,
  findByLink,
  link,
  PLAIN_SECRET,
  removeLink,
  SEALED_SECRET,
  tokenHash,
  type StoredLink,
} from "./link-db.ts";
import { createClip, createClipInSlots, db, one, setupMigratedDb, subjectOf } from "./test-db.ts";

setupMigratedDb();

describe("channel_subject_of", () => {
  const subjectOfClip = (clipId: string) =>
    one<{ subject: unknown }>("select copypaste.channel_subject_of($1) as subject", [clipId]).then(
      (r) => r.subject,
    );

  it("reads what the clip's channels are of: it and its links, in the order given", async () => {
    const clipId = await createClip();
    const { link_id: read } = await addLink(clipId, link("read"));
    const { link_id: write } = await addLink(clipId, link("write"));
    expect(await subjectOfClip(clipId)).toEqual(
      subjectOf(clipId, {
        clip_links: [
          { link_id: String(read), kind: "read" },
          { link_id: String(write), kind: "write" },
        ],
      }),
    );
  });

  it("reads whether it burns after reading", async () => {
    const clipId = await createClip();
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
    expect(await subjectOfClip(clipId)).toEqual(subjectOf(clipId, { burn_after_read: true }));
  });

  it("reads an encrypted clip's key, and nothing for no clip", async () => {
    const clipId = await createClipInSlots();
    expect(await subjectOfClip(clipId)).toEqual(
      subjectOf(clipId, { encrypted: true, key_id: "key-1" }),
    );
    expect(await subjectOfClip(crypto.randomUUID())).toBeNull();
  });
});

describe("clip_without_text", () => {
  it("reads the clip with its links", async () => {
    const clipId = await createClip();
    const { link_id } = await addLink(clipId, link("write"));
    const { clip } = await one<{ clip: { clip_links: StoredLink[] } }>(
      "select copypaste.clip_without_text($1) as clip",
      [clipId],
    );
    expect(clip.clip_links).toEqual([
      { link_id, kind: "write", secret: PLAIN_SECRET, key_id: null },
    ]);
  });
});

describe("find_and_renew_clip", () => {
  it("reads the clip whole with its links", async () => {
    const clipId = await createClip();
    const { link_id } = await addLink(clipId, link("read"));
    const { found } = await one<{ found: { clip: { clip_links: StoredLink[] } } }>(
      `select copypaste.find_and_renew_clip(slug, '{}') as found from clips where id = $1`,
      [clipId],
    );
    expect(found.clip.clip_links).toEqual([
      { link_id, kind: "read", secret: PLAIN_SECRET, key_id: null },
    ]);
  });
});

describe("burn_clip", () => {
  it("reads a clip it doesn't burn with its links", async () => {
    const clipId = await createClip();
    const { link_id } = await addLink(clipId, link("read"));
    const { clip } = await one<{ clip: { clip_links: StoredLink[] } }>(
      "select copypaste.burn_clip($1, null, now()) as clip",
      [clipId],
    );
    expect(clip.clip_links).toEqual([
      { link_id, kind: "read", secret: PLAIN_SECRET, key_id: null },
    ]);
  });
});

describe("find_and_renew_clip_by_link", () => {
  it("reads the live clip by the link a token's hash names, without its text unless asked", async () => {
    const clipId = await createClip();
    const sent = link("write");
    const { link_id } = await addLink(clipId, sent);
    const found = await findByLink(sent.token_hash);
    expect(found?.link).toEqual({
      link_id,
      kind: "write",
      read_slot: null,
      entry_key_mac: null,
    });
    // As every read without text has it (clip_with_files).
    expect(found?.clip).toMatchObject({
      id: clipId,
      clip_files: [],
      last_save_id: null,
      has_crdt_state: false,
    });
    expect(found?.clip).not.toHaveProperty("content");
    const whole = await findByLink(sent.token_hash, { withText: true });
    expect(whole?.clip).toMatchObject({ id: clipId, content: "", clip_updates: [] });
    expect(whole?.clip.clip_links).toEqual([
      { link_id, kind: "write", secret: PLAIN_SECRET, key_id: null },
    ]);
  });

  it("names a read-only link's read slot on an encrypted clip", async () => {
    const clipId = await createClipInSlots();
    const sent = link("read", SEALED_SECRET);
    await addLink(clipId, sent, { keyId: "key-1" });
    expect((await findByLink(sent.token_hash))?.link).toMatchObject({
      kind: "read",
      read_slot: sent.read_slot,
    });
    expect(sent.read_slot).not.toBeNull();
  });

  it("reads none for a hash no link has, a link turned off, or a link of an expired clip", async () => {
    expect(await findByLink(tokenHash())).toBeNull();
    const clipId = await createClip();
    const off = link("read");
    const { link_id } = await addLink(clipId, off);
    await removeLink(clipId, String(link_id));
    expect(await findByLink(off.token_hash)).toBeNull();
    const sent = link("read");
    await addLink(clipId, sent);
    await db.query("update clips set expires_at = now() - interval '1 second' where id = $1", [
      clipId,
    ]);
    expect(await findByLink(sent.token_hash)).toBeNull();
  });

  it("reads none once the link is turned off while it renews the clip, never a clip without it", async () => {
    // Kept while in use, so the renewal's check runs, which turns off every link as another
    // request committing then would.
    const clipId = await createClip(null);
    const sent = link("read");
    await addLink(clipId, sent);
    await db.exec(`
      create or replace function copypaste.kept_while_used_renew_below(p_kept_days int)
      returns interval language plpgsql volatile set search_path = '' as $fn$
      begin
        delete from copypaste.clip_links;
        return make_interval(days => p_kept_days);
      end;
      $fn$`);
    expect(await findByLink(sent.token_hash, { renewing: ["read"] })).toBeNull();
  });

  it("never reads another clip made under the name since, which holds none of its links", async () => {
    const clipId = await createClip();
    const sent = link("read");
    await addLink(clipId, sent);
    const { slug } = await one<{ slug: string }>("select slug from clips where id = $1", [clipId]);
    await db.query("select copypaste.delete_clip($1)", [clipId]);
    await db.query(
      `insert into clips (slug, owner_token_hash, expires_at)
       values ($1, 'hash', now() + interval '15 minutes')`,
      [slug],
    );
    expect(await findByLink(sent.token_hash)).toBeNull();
  });
});
