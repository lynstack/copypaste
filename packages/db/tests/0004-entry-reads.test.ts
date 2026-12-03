import { describe, expect, it } from "vitest";
import { clipWithEntries } from "./entry-db.ts";
import {
  addLink,
  ENTRY_KEY_MAC,
  findByLink,
  link,
  PLAIN_SECRET,
  SEALED_SECRET,
  type StoredLink,
} from "./link-db.ts";
import { createClip, createClipInSlots, ENTRY_KEY, one, setupMigratedDb } from "./test-db.ts";

setupMigratedDb();

type Entries = {
  entry_key: { key_id: string; public_key: string; private_key: string } | null;
  entries: { seq: number; key_id: string | null; entry: string }[];
  links: StoredLink[];
};
const findEntries = (clipId: string) =>
  one<{ found: Entries | null }>("select copypaste.find_clip_entries($1) as found", [clipId]).then(
    (r) => r.found,
  );

const slugOf = async (clipId: string) =>
  (await one<{ slug: string }>("select slug from clips where id = $1", [clipId])).slug;

describe("find_clip_entries", () => {
  it("lists the clip's entries, oldest first, and no entry key of an unencrypted clip", async () => {
    const clipId = await createClip();
    const { linkId, entries } = await clipWithEntries(clipId, ["one", "two"]);
    await clipWithEntries(await createClip(), ["another clip's"]);
    expect(await findEntries(clipId)).toEqual({
      entry_key: null,
      entries,
      links: [{ link_id: linkId, kind: "write", secret: PLAIN_SECRET, key_id: null }],
    });
    expect(entries.map((e) => e.entry)).toEqual(["one", "two"]);
  });

  it("lists the links the clip holds, in the order given, and none of another clip's", async () => {
    const clipId = await createClip();
    const first = link("read");
    const second = link("write");
    await addLink(clipId, first);
    await addLink(clipId, second);
    await addLink(await createClip(), link("write"));
    expect((await findEntries(clipId))?.links).toEqual(
      [first, second].map((given) => ({
        link_id: given.link_id,
        kind: given.kind,
        secret: PLAIN_SECRET,
        key_id: null,
      })),
    );
  });

  it("gives an encrypted clip's entry key pair, the private key wrapped", async () => {
    const clipId = await createClipInSlots();
    expect(await findEntries(clipId)).toEqual({
      entry_key: { key_id: "key-1", ...ENTRY_KEY },
      entries: [],
      links: [],
    });
  });

  it("finds nothing for no clip", async () => {
    expect(await findEntries(crypto.randomUUID())).toBeNull();
  });
});

describe("a clip as read", () => {
  it("says how many entries it holds unmerged, without its text and whole", async () => {
    const clipId = await createClip();
    await clipWithEntries(clipId, ["one", "two"]);
    const slug = await slugOf(clipId);
    const { meta } = await one<{ meta: { pending_entries: number } }>(
      "select copypaste.find_clip_without_text($1) as meta",
      [slug],
    );
    expect(meta.pending_entries).toBe(2);
    const { found } = await one<{ found: { clip: { pending_entries: number } } }>(
      "select copypaste.find_and_renew_clip($1, '{}') as found",
      [slug],
    );
    expect(found.clip.pending_entries).toBe(2);
  });

  it("holds none of another clip's entries", async () => {
    const clipId = await createClip();
    await clipWithEntries(await createClip(), ["another clip's"]);
    const { meta } = await one<{ meta: { pending_entries: number } }>(
      "select copypaste.find_clip_without_text($1) as meta",
      [await slugOf(clipId)],
    );
    expect(meta.pending_entries).toBe(0);
  });

  it("names an encrypted clip's entry public key, never its private key", async () => {
    const clipId = await createClipInSlots();
    const slug = await slugOf(clipId);
    const { meta } = await one<{ meta: Record<string, unknown> }>(
      "select copypaste.find_clip_without_text($1) as meta",
      [slug],
    );
    expect(meta).toMatchObject({ entry_public_key: ENTRY_KEY.public_key });
    expect(meta).not.toHaveProperty("entry_private_key");
    const { found } = await one<{ found: { clip: Record<string, unknown> } }>(
      "select copypaste.find_and_renew_clip($1, '{}') as found",
      [slug],
    );
    expect(found.clip).toMatchObject({ entry_public_key: ENTRY_KEY.public_key });
    expect(found.clip).not.toHaveProperty("entry_private_key");
  });
});

describe("find_and_renew_clip_by_link", () => {
  it("names a write-only link's code of an encrypted clip's entry public key", async () => {
    const clipId = await createClipInSlots();
    const sent = link("write", SEALED_SECRET);
    await addLink(clipId, sent, { keyId: "key-1" });
    const found = await findByLink(sent.token_hash);
    expect(found?.link).toMatchObject({ kind: "write", entry_key_mac: ENTRY_KEY_MAC });
    expect(found?.clip).toMatchObject({ entry_public_key: ENTRY_KEY.public_key });
    expect(found?.clip).not.toHaveProperty("entry_private_key");
    const whole = await findByLink(sent.token_hash, { withText: true });
    expect(whole?.clip).toMatchObject({ id: clipId });
    expect(whole?.clip).not.toHaveProperty("entry_private_key");
  });
});
