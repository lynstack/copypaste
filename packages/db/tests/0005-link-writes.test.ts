import { MAX_CLIP_LINKS_OF_A_KIND, maxLinksOfKind } from "@copypaste/core/limits";
import {
  ADD_LINK_CASES,
  type LinkWriteClip,
  REMOVE_LINK_CASES,
  TEST_SITE_LIMITS,
} from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import {
  addLink,
  link,
  linksOf,
  PLAIN_SECRET,
  removeLink,
  SEALED_SECRET,
  versionOf,
} from "./link-db.ts";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import { createClip, createClipInSlots, db, setupMigratedDb, subjectOf } from "./test-db.ts";

setupMigratedDb();

describe("add_clip_link_as_authorized", () => {
  it("gives the clip the link, moving its version on, and lists its links in order", async () => {
    const clipId = await createClip();
    const read = await addLink(clipId, link("read"));
    const write = await addLink(clipId, link("write"));

    expect(read.status).toBe("ok");
    expect(write.links).toEqual([
      { link_id: read.link_id, kind: "read", secret: PLAIN_SECRET, key_id: null },
      { link_id: write.link_id, kind: "write", secret: PLAIN_SECRET, key_id: null },
    ]);
    expect(await versionOf(clipId)).toBe(3);
    // Each with the channels its devices were on: the clip's links before it gave one.
    expect(read.announce_on).toEqual(subjectOf(clipId));
    expect(write.announce_on).toEqual(
      subjectOf(clipId, { clip_links: [{ link_id: String(read.link_id), kind: "read" }] }),
    );
  });

  it("returns the channels its devices were on before it replaced a link, under its key", async () => {
    const clipId = await createClipInSlots();
    const first = await addLink(clipId, link("read", SEALED_SECRET), { keyId: "key-1" });
    const replaced = String(first.link_id);
    const answer = await addLink(clipId, link("read", SEALED_SECRET), {
      keyId: "key-1",
      replaces: replaced,
    });
    expect(answer.announce_on).toEqual(
      subjectOf(clipId, {
        encrypted: true,
        key_id: "key-1",
        clip_links: [{ link_id: replaced, kind: "read" }],
      }),
    );
  });

  it("keeps an encrypted clip's link under its key, its secret sealed", async () => {
    const clipId = await createClipInSlots();
    const answer = await addLink(clipId, link("read", SEALED_SECRET), { keyId: "key-1" });
    expect(answer.links).toEqual([
      { link_id: answer.link_id, kind: "read", secret: SEALED_SECRET, key_id: "key-1" },
    ]);
  });

  it.each([
    ["a plain secret under a key", true, PLAIN_SECRET],
    ["a sealed secret without one", false, SEALED_SECRET],
  ])("refuses %s", async (_, encrypted, secret) => {
    const clipId = encrypted ? await createClipInSlots() : await createClip();
    const keyId = encrypted ? "key-1" : null;
    await expect(addLink(clipId, link("read", secret), { keyId })).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("refuses a link whose token hash another link has", async () => {
    const sent = link("read");
    await addLink(await createClip(), sent);
    await expect(addLink(await createClip(), sent)).rejects.toMatchObject({ code: "23505" });
  });

  it("is gone for no clip, or an expired one", async () => {
    expect((await addLink(crypto.randomUUID(), link("read"))).status).toBe("gone");
    const expired = await createClip("now() - interval '1 second'");
    expect((await addLink(expired, link("read"))).status).toBe("gone");
  });

  it.each([
    ["its burn-after-read setting", { burn: true }],
    ["its key", { keyId: "key-1" }],
  ])("is changed when %s moved since it was authorized", async (_, options) => {
    const clipId = await createClip();
    expect((await addLink(clipId, link("read"), options)).status).toBe("changed");
    expect(await linksOf(clipId)).toEqual([]);
  });

  it(`holds a clip to ${MAX_CLIP_LINKS_OF_A_KIND} links of each kind`, async () => {
    const clipId = await createClip();
    for (let i = 0; i < MAX_CLIP_LINKS_OF_A_KIND; i++) {
      expect((await addLink(clipId, link("read"))).status).toBe("ok");
    }
    expect((await addLink(clipId, link("read"))).status).toBe("full");
    expect((await addLink(clipId, link("write"))).status).toBe("ok");
    expect(await linksOf(clipId)).toHaveLength(MAX_CLIP_LINKS_OF_A_KIND + 1);
  });

  it(`holds a clip to ${MAX_CLIP_LINKS_OF_A_KIND} of a kind whatever larger limit it is given`, async () => {
    const clipId = await createClip();
    const maxLinks = MAX_CLIP_LINKS_OF_A_KIND + 1;
    for (let i = 0; i < MAX_CLIP_LINKS_OF_A_KIND; i++) {
      expect((await addLink(clipId, link("read"), { maxLinks })).status).toBe("ok");
    }
    expect((await addLink(clipId, link("read"), { maxLinks })).status).toBe("full");
    expect(await linksOf(clipId)).toHaveLength(MAX_CLIP_LINKS_OF_A_KIND);
  });

  it("replaces a link of the same kind in one write, in its place, even at the limit", async () => {
    const clipId = await createClip();
    const added = [];
    for (let i = 0; i < MAX_CLIP_LINKS_OF_A_KIND; i++)
      added.push(await addLink(clipId, link("read")));
    const old = String(added[0]?.link_id);

    const answer = await addLink(clipId, link("read"), { replaces: old });
    expect(answer.status).toBe("ok");
    const ids = (await linksOf(clipId)).map((l) => l.link_id);
    expect(ids).toHaveLength(MAX_CLIP_LINKS_OF_A_KIND);
    expect(ids).not.toContain(old);
    // In the replaced link's place in the order given.
    expect(ids[0]).toBe(answer.link_id);
  });

  it.each([
    ["no longer the clip's", async () => crypto.randomUUID()],
    [
      "of the other kind",
      async (clipId: string) => String((await addLink(clipId, link("write"))).link_id),
    ],
    [
      "another clip's",
      async () => String((await addLink(await createClip(), link("read"))).link_id),
    ],
  ])("is missing when the link it replaces is %s, giving none", async (_, replaced) => {
    const clipId = await createClip();
    const replaces = await replaced(clipId);
    const before = await linksOf(clipId);
    expect((await addLink(clipId, link("read"), { replaces })).status).toBe("missing");
    expect(await linksOf(clipId)).toEqual(before);
  });

  it("keeps its request with the link's id, and a copy waiting on it is replayed", async () => {
    const clipId = await createClip();
    const first = await addLink(clipId, link("read"), { idempotencyKey: REQUEST_KEY });
    expect(await keptRequest()).toEqual({
      clip_id: clipId,
      kind: "add_link",
      version: 2,
      answer: { link_id: first.link_id },
      hours: 24,
    });
    const again = await addLink(clipId, link("read"), { idempotencyKey: REQUEST_KEY });
    expect(again).toEqual({ status: "replayed", link_id: first.link_id, links: first.links });
    expect(await linksOf(clipId)).toHaveLength(1);
  });

  it("keeps no request it refused", async () => {
    const clipId = await createClip();
    await addLink(clipId, link("read"), { burn: true, idempotencyKey: REQUEST_KEY });
    expect(await keptRequest()).toBeUndefined();
  });
});

describe("remove_clip_link_as_authorized", () => {
  it("takes the link, the clip's others staying", async () => {
    const clipId = await createClip();
    const gone = await addLink(clipId, link("read"));
    const kept = await addLink(clipId, link("write"));
    const answer = await removeLink(clipId, String(gone.link_id));
    expect(await versionOf(clipId)).toBe(4);
    expect(answer).toEqual({
      status: "ok",
      taken: true,
      links: [{ link_id: kept.link_id, kind: "write", secret: PLAIN_SECRET, key_id: null }],
      // The channels its devices were on: the clip's links before it took one.
      announce_on: subjectOf(clipId, {
        clip_links: [
          { link_id: String(gone.link_id), kind: "read" },
          { link_id: String(kept.link_id), kind: "write" },
        ],
      }),
    });
  });

  it("is done when the link is already off, and never takes another clip's", async () => {
    const clipId = await createClip();
    const other = await createClip();
    const theirs = await addLink(other, link("read"));
    expect(await removeLink(clipId, String(theirs.link_id))).toEqual({
      status: "ok",
      taken: false,
      links: [],
      announce_on: subjectOf(clipId),
    });
    expect(await linksOf(other)).toHaveLength(1);
    expect(await versionOf(clipId)).toBe(1);
    expect(await versionOf(other)).toBe(2);
  });

  it("is gone for no clip, and changed when what it was authorized against moved", async () => {
    const clipId = await createClip();
    const { link_id } = await addLink(clipId, link("read"));
    expect((await removeLink(crypto.randomUUID(), String(link_id))).status).toBe("gone");
    expect((await removeLink(clipId, String(link_id), true)).status).toBe("changed");
    expect((await removeLink(clipId, String(link_id), false, "key-1")).status).toBe("changed");
    expect(await linksOf(clipId)).toHaveLength(1);
  });
});

/** The clip a link-write case finds, made as it says; null for none. */
async function clipOf(clip: LinkWriteClip | null) {
  if (clip === null) return { clipId: crypto.randomUUID(), keyId: null, links: [] as string[] };
  const encrypted = clip.keyed === "encrypted";
  const clipId = encrypted ? await createClipInSlots() : await createClip();
  const keyId = encrypted ? "key-1" : null;
  const secret = encrypted ? SEALED_SECRET : PLAIN_SECRET;
  const links: string[] = [];
  for (const [kind, count] of [
    ["read", clip.readLinks],
    ["write", clip.writeLinks],
  ] as const) {
    for (let i = 0; i < (count ?? 0); i++) {
      links.push(String((await addLink(clipId, link(kind, secret), { keyId })).link_id));
    }
  }
  if (clip.burning) {
    await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
  }
  if (clip.expired) {
    await db.query("update clips set expires_at = now() - interval '1 second' where id = $1", [
      clipId,
    ]);
  }
  return { clipId, keyId, links };
}

describe("add_clip_link_as_authorized by the shared cases", () => {
  it.each(ADD_LINK_CASES)("answers $when: $outcome", async (c) => {
    const { clipId, keyId, links } = await clipOf(c.clip);
    const secret = c.clip?.keyed === "encrypted" ? SEALED_SECRET : PLAIN_SECRET;
    // A copy sent again names the id its first copy chose, which the clip then has.
    const given = link(c.add.kind, secret);
    if (c.add.idTaken) given.link_id = String(links[0]);
    if (c.add.replayed) {
      await addLink(clipId, given, { keyId, idempotencyKey: REQUEST_KEY });
    }
    if (c.add.otherWrite) {
      await db.query("select copypaste.record_clip_request($1, $2, 'save', 1)", [
        REQUEST_KEY,
        clipId,
      ]);
    }
    const otherKind = c.add.replaces === "otherKind" ? links[0] : undefined;
    const replaces = {
      none: null,
      sameKind: links[0] ?? null,
      otherKind: otherKind ?? null,
      gone: crypto.randomUUID(),
    }[c.add.replaces ?? "none"];
    const before = c.clip ? await linksOf(clipId) : [];
    const answer = await addLink(clipId, given, {
      burn: c.add.burnChanged ?? false,
      keyId: c.add.keyChanged ? "key-2" : keyId,
      replaces,
      idempotencyKey: c.add.replayed || c.add.otherWrite ? REQUEST_KEY : null,
      maxLinks: maxLinksOfKind(TEST_SITE_LIMITS, c.add.kind),
    });
    expect(answer.status).toBe(c.outcome);
    if (c.outcome !== "ok" && c.clip) expect(await linksOf(clipId)).toEqual(before);
    if (c.outcome === "ok") {
      // Given after the clip's links, or in the place of the one it replaces.
      const ids = before.map((l) => l.link_id);
      const given = String(answer.link_id);
      expect((await linksOf(clipId)).map((l) => l.link_id)).toEqual(
        replaces === null ? [...ids, given] : ids.map((id) => (id === replaces ? given : id)),
      );
    }
  });
});

describe("remove_clip_link_as_authorized by the shared cases", () => {
  it.each(REMOVE_LINK_CASES)("answers $when: $outcome", async (c) => {
    const { clipId, keyId, links } = await clipOf(c.clip);
    const linkId = c.remove.link === "clip's" ? String(links[0]) : crypto.randomUUID();
    const before = c.clip
      ? { links: await linksOf(clipId), version: await versionOf(clipId) }
      : null;
    const answer = await removeLink(
      clipId,
      linkId,
      c.remove.burnChanged ?? false,
      c.remove.keyChanged ? "key-2" : keyId,
    );
    expect(answer.status).toBe(c.outcome);
    if (before) {
      const after = { links: await linksOf(clipId), version: await versionOf(clipId) };
      if (c.takes) expect(after).toEqual({ links: [], version: before.version + 1 });
      else expect(after).toEqual(before);
    }
  });
});

describe("a link's id", () => {
  it("is the clip's own: another clip may hold a link of the same id", async () => {
    const one = await createClip();
    const other = await createClip();
    const given = link("read");
    expect((await addLink(one, given)).status).toBe("ok");
    const again = { ...link("read"), link_id: given.link_id };
    expect((await addLink(other, again)).status).toBe("ok");
    expect((await linksOf(other)).map((l) => l.link_id)).toEqual([given.link_id]);
  });
});
