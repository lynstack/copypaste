import type { LinkKind } from "@copypaste/core/access";
import { SEALED_LINK_SECRET_LENGTH, WRAPPED_KEY_LENGTH } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import type { ClipLinkRow, WholeClip } from "@copypaste/db/rows";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { callRoute, clipRow, IN_SLOTS, proofHeaders } from "./test/clip-fixtures.ts";
import { writeConcurrently } from "./test/clip-route-state.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("./owner-token.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof OwnerTokenModule>()),
  ...(await import("./test/clip-route-world.ts")).ownerTokenDoubles,
}));
vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));
vi.mock("./announce.ts", async () => (await import("./test/clip-route-world.ts")).announceDoubles);

const deps = testDeps();
const { addClipLink, removeClipLink, listClipLinks } = createApiRoutes(deps);

const KEY = "77777777-7777-4777-8777-777777777777";
const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const PLAIN = "AbC_-9xyzXYZ0123456789";
const SEALED = `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`;
const FIRST_LINK = "55555555-5555-4555-8555-000000000000";
const OLD_LINK = "66666666-6666-4666-8666-000000000001";
const changed = { event: "changed", payload: {} };
const READ_SLOT = `${"C".repeat(WRAPPED_KEY_LENGTH - 2)}==`;
const adding = {
  linkId: FIRST_LINK,
  kind: "read",
  token: TOKEN,
  secret: PLAIN,
  readSlot: null,
  entryKeyMac: null,
  replaces: null,
};
/** A read-only link as an encrypted clip keeps one: its secret sealed, with its read slot. */
const SEALED_READ = { secret: SEALED, readSlot: READ_SLOT };
/** A write-only link as an encrypted clip keeps one: sealed, with its code of the entry key. */
const SEALED_WRITE = { kind: "write", secret: SEALED, entryKeyMac: SAVE_CASE.entryKeyMac };

/** A link the clip holds, of `kind`, as written on an unencrypted clip. */
const linkRow = (link_id: string, kind: LinkKind = "read"): ClipLinkRow => ({
  link_id,
  kind,
  secret: PLAIN,
  key_id: null,
});

/** Sends `body` to give a link, about the clip under the name, under `KEY`. */
function add(body: unknown, { proves = true, createdAt = SAVE_CASE.createdAt as string } = {}) {
  const headers = {
    [CLIP_CREATED_AT_HEADER]: createdAt,
    [IDEMPOTENCY_KEY_HEADER]: KEY,
    ...proofHeaders(proves),
  };
  return callRoute(addClipLink, { slug: "my-clip" }, { body, headers });
}

/** Asks to turn off the link `linkId`, about the clip under the name. */
function remove(linkId: string, { proves = true } = {}) {
  const headers = { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt, ...proofHeaders(proves) };
  return callRoute(removeClipLink, { slug: "my-clip", linkId }, { method: "DELETE", headers });
}

/** What the route responded with: "ok", or the refusal's code (else "invalid" and its status). */
async function outcomeOf(res: Response) {
  const answer = (await res.json()) as { code?: string };
  if (res.ok) return "ok";
  return answer.code ?? `invalid ${res.status}`;
}

/** The clip kinds a link write may find, as rows. */
const KINDS = {
  plain: {},
  encrypted: IN_SLOTS,
  burn: { burn_after_read: true },
} satisfies Record<string, Partial<WholeClip>>;

beforeEach(() => {
  resetWorld();
  world.owner = true;
});

// [who, the clip, whether it proves the key, outcome]: `manageLinks`, through `canDo`.
const AUTHORIZED: [string, keyof typeof KINDS, boolean, boolean, string][] = [
  ["the creator", "plain", true, false, "ok"],
  ["a stranger", "plain", false, false, "deniedManageLinks"],
  ["the creator", "burn", true, false, "deniedManageLinks"],
  ["the creator, proving the key", "encrypted", true, true, "ok"],
  ["the creator", "encrypted", true, false, "keyRequired"],
  ["a stranger, proving the key", "encrypted", false, true, "deniedManageLinks"],
];

describe("POST /api/clip/links", () => {
  it.each(AUTHORIZED)("answers %s on a %s clip: %s", async (_, kind, owner, proves, outcome) => {
    world.owner = owner;
    world.current = clipRow(KINDS[kind]);
    const found = world.current;
    const form = kind === "encrypted" ? SEALED_READ : {};
    expect(await outcomeOf(await add({ ...adding, ...form }, { proves }))).toBe(outcome);
    if (outcome !== "ok") {
      expect(world.current).toEqual(found);
      expect(world.announced).toEqual([]);
    }
  });

  it("gives the link by its token's hash, moves the version on and tells the clip's devices", async () => {
    world.current = clipRow({ clip_links: [linkRow(OLD_LINK, "write")] });
    const res = await add(adding);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      linkId: FIRST_LINK,
      links: [
        { linkId: OLD_LINK, kind: "write", secret: PLAIN, keyId: null },
        { linkId: FIRST_LINK, kind: "read", secret: PLAIN, keyId: null },
      ],
    });
    expect([...world.linkTokens]).toEqual([[hashSecret(TOKEN), FIRST_LINK]]);
    expect(world.current?.version).toBe(2);
    expect(world.authorized).toEqual([{ write: "addLink", burn: false, key: KEY, keyId: null }]);
    expect(world.applied.get(KEY)).toEqual({
      clipId: clipRow().id,
      kind: "add_link",
      version: 2,
      answer: { link_id: FIRST_LINK },
    });
    expect(world.announced).toEqual([changed]);
  });

  it("answers a retry from its record, writing nothing, with the clip's links as they are now", async () => {
    world.current = clipRow();
    await add(adding);
    // Another link given since, which the retry's answer lists but doesn't name as its own.
    const { current } = world;
    if (current)
      world.current = { ...current, clip_links: [...current.clip_links, linkRow(OLD_LINK)] };
    const res = await add(adding);
    expect(await res.json()).toEqual({
      linkId: FIRST_LINK,
      links: [
        { linkId: FIRST_LINK, kind: "read", secret: PLAIN, keyId: null },
        { linkId: OLD_LINK, kind: "read", secret: PLAIN, keyId: null },
      ],
    });
    expect(world.authorized).toHaveLength(1);
    expect(world.announced).toEqual([changed]);
  });

  it("handles a retry as new once the name holds another clip, refusing it as replaced", async () => {
    world.current = clipRow();
    await add(adding);
    world.current = clipRow({
      id: "22222222-2222-4222-8222-222222222222",
      created_at: SAVE_CASE.otherCreatedAt,
    });
    expect(await outcomeOf(await add(adding))).toBe("replaced");
    expect(world.current.clip_links).toEqual([]);
  });

  it("refuses a retry from one who may no longer manage the clip's links", async () => {
    world.current = clipRow();
    await add(adding);
    world.owner = false;
    expect(await outcomeOf(await add(adding))).toBe("deniedManageLinks");
  });

  it("answers a copy that waited while its first gave the link from that copy's record", async () => {
    world.current = clipRow();
    // The first copy commits, and keeps its record, after this one looked for it.
    world.beforeWrite = () => {
      const { current } = world;
      if (current) world.current = { ...current, version: 2, clip_links: [linkRow(OLD_LINK)] };
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "add_link",
        version: 2,
        answer: { link_id: OLD_LINK },
      });
    };
    const res = await add(adding);
    expect(await res.json()).toEqual({
      linkId: OLD_LINK,
      links: [{ linkId: OLD_LINK, kind: "read", secret: PLAIN, keyId: null }],
    });
    expect(world.announced).toEqual([]);
  });

  // [case, the clip, the link sent]: a read-only link's read slot on an encrypted clip alone.
  it.each([
    ["a secret as written for an encrypted clip", IN_SLOTS, { readSlot: READ_SLOT }],
    ["a sealed secret for an unencrypted clip", {}, { secret: SEALED }],
    ["a read-only link of an encrypted clip without its read slot", IN_SLOTS, { secret: SEALED }],
    ["a read slot on an unencrypted clip", {}, { readSlot: READ_SLOT }],
    ["a write-only link with a read slot", IN_SLOTS, { ...SEALED_WRITE, readSlot: READ_SLOT }],
    [
      "a write-only link of an encrypted clip without its code of the entry public key",
      IN_SLOTS,
      { ...SEALED_WRITE, entryKeyMac: null },
    ],
    [
      "a read-only link with a code of the entry public key",
      IN_SLOTS,
      { ...SEALED_READ, entryKeyMac: SAVE_CASE.entryKeyMac },
    ],
    [
      "a code of the entry public key on an unencrypted clip",
      {},
      { kind: "write", entryKeyMac: SAVE_CASE.entryKeyMac },
    ],
  ])("refuses %s as encryption, giving none", async (_, row, sent) => {
    world.current = clipRow(row);
    expect(await outcomeOf(await add({ ...adding, ...sent }))).toBe("encryption");
    expect(world.authorized).toEqual([]);
  });

  it("gives a read-only link of an encrypted clip its read slot, which its holder reads by", async () => {
    world.current = clipRow(IN_SLOTS);
    expect(await outcomeOf(await add({ ...adding, ...SEALED_READ }))).toBe("ok");
    expect([...world.readSlots]).toEqual([[FIRST_LINK, READ_SLOT]]);
  });

  it("gives a write-only link of an encrypted clip its code of the entry public key", async () => {
    world.current = clipRow(IN_SLOTS);
    expect(await outcomeOf(await add({ ...adding, ...SEALED_WRITE }))).toBe("ok");
    expect([...world.entryKeyMacs]).toEqual([[FIRST_LINK, SAVE_CASE.entryKeyMac]]);
    expect([...world.readSlots]).toEqual([]);
  });

  it("refuses a link in place of one the clip no longer holds as linksChanged", async () => {
    world.current = clipRow();
    expect(await outcomeOf(await add({ ...adding, replaces: OLD_LINK }))).toBe("linksChanged");
  });

  it("refuses a link past the site's most of its kind as linksFull", async () => {
    const links = Array.from({ length: TEST_SITE_LIMITS.maxReadLinks }, (_, i) =>
      linkRow(`66666666-6666-4666-8666-${String(i).padStart(12, "0")}`),
    );
    world.current = clipRow({ clip_links: links });
    expect(await outcomeOf(await add(adding))).toBe("linksFull");
    expect(world.current.clip_links).toEqual(links);
  });

  it.each([
    ["gives one beside as many as the read-only links' most", TEST_SITE_LIMITS.maxReadLinks, "ok"],
    ["refuses one past their own most", TEST_SITE_LIMITS.maxWriteLinks, "linksFull"],
  ])("holds write-only links to the site's most of their own: %s", async (_, held, outcome) => {
    const links = Array.from({ length: held }, (_, i) =>
      linkRow(`66666666-6666-4666-8666-${String(i).padStart(12, "0")}`, "write"),
    );
    world.current = clipRow({ clip_links: links });
    expect(await outcomeOf(await add({ ...adding, kind: "write" }))).toBe(outcome);
  });

  it("checks again a clip whose key changed while giving it, and refuses it then", async () => {
    world.current = clipRow();
    world.beforeWrite = () => writeConcurrently(IN_SLOTS);
    // Turned encryption on: the link's secret is no longer in the clip's form.
    expect(await outcomeOf(await add(adding))).toBe("encryption");
    expect(world.authorized.map((w) => w.keyId)).toEqual([null]);
  });

  it("refuses a link for a clip deleted while giving it as notFound", async () => {
    world.current = clipRow();
    world.beforeWrite = () => (world.current = null);
    expect(await outcomeOf(await add(adding))).toBe("notFound");
    expect(world.announced).toEqual([]);
  });

  it("refuses a link asked for on a clip made again under the name as replaced", async () => {
    world.current = clipRow();
    const res = await add(adding, { createdAt: SAVE_CASE.otherCreatedAt });
    expect(await outcomeOf(res)).toBe("replaced");
    expect(world.authorized).toEqual([]);
  });

  it("refuses a link sent with no Idempotency-Key with 400, giving none", async () => {
    world.current = clipRow();
    const headers = { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt };
    const res = await callRoute(addClipLink, { slug: "my-clip" }, { body: adding, headers });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Send an idempotency-key header" });
    expect(world.authorized).toEqual([]);
  });

  it.each([
    ["a token cut short", { ...adding, token: TOKEN.slice(1) }],
    ["another kind", { ...adding, kind: "edit" }],
  ])("refuses %s with 400", async (_, body) => {
    world.current = clipRow();
    expect(await outcomeOf(await add(body))).toBe("invalid 400");
  });
});

describe("POST /api/clip/links, of an id the clip has", () => {
  it("refuses a link of an id one of the clip's has as linkTaken, giving nothing", async () => {
    world.current = clipRow({ clip_links: [linkRow(FIRST_LINK, "write")] });
    const before = world.current;
    expect(await outcomeOf(await add(adding))).toBe("linkTaken");
    expect(world.current).toBe(before);
  });
});

describe("DELETE /api/clip/links/[linkId]", () => {
  it("turns off the link, moves the version on and tells the clip's devices", async () => {
    world.current = clipRow({ clip_links: [linkRow(OLD_LINK), linkRow(FIRST_LINK, "write")] });
    const res = await remove(OLD_LINK);
    expect(await res.json()).toEqual({
      links: [{ linkId: FIRST_LINK, kind: "write", secret: PLAIN, keyId: null }],
    });
    expect(world.current?.version).toBe(2);
    expect(world.authorized).toEqual([{ write: "removeLink", burn: false, keyId: null }]);
    expect(world.announced).toEqual([changed]);
    // On the channels the link's holder was on, which turning it off moves.
    const clip = { id: clipRow().id, burn: false, encrypted: false };
    expect(world.announcedTo).toEqual([
      { slug: "my-clip", clip: { ...clip, readLinks: [OLD_LINK] } },
    ]);
  });

  it("answers a link already off with the clip's links, its version kept", async () => {
    world.current = clipRow({ clip_links: [linkRow(FIRST_LINK)] });
    const res = await remove(OLD_LINK);
    expect(await res.json()).toEqual({
      links: [{ linkId: FIRST_LINK, kind: "read", secret: PLAIN, keyId: null }],
    });
    expect(world.current?.version).toBe(1);
    expect(world.announced).toEqual([]);
  });

  it.each(AUTHORIZED.filter(([, , , , outcome]) => outcome !== "ok"))(
    "answers %s on a %s clip: %s",
    async (_, kind, owner, proves, outcome) => {
      world.owner = owner;
      world.current = clipRow({ ...KINDS[kind], clip_links: [linkRow(OLD_LINK)] });
      expect(await outcomeOf(await remove(OLD_LINK, { proves }))).toBe(outcome);
      expect(world.current.clip_links).toEqual([linkRow(OLD_LINK)]);
    },
  );

  it("refuses a link of a clip deleted while turning it off as notFound", async () => {
    world.current = clipRow({ clip_links: [linkRow(OLD_LINK)] });
    world.beforeWrite = () => (world.current = null);
    expect(await outcomeOf(await remove(OLD_LINK))).toBe("notFound");
    expect(world.announced).toEqual([]);
  });

  it("checks again a clip whose burn-after-read changed while turning it off, refusing it then", async () => {
    world.current = clipRow({ clip_links: [linkRow(OLD_LINK)] });
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    expect(await outcomeOf(await remove(OLD_LINK))).toBe("deniedManageLinks");
    expect(world.authorized.map((w) => w.burn)).toEqual([false]);
  });

  it("refuses a link id that isn't one with 400", async () => {
    expect(await outcomeOf(await remove("l1"))).toBe("invalid 400");
  });
});

describe("GET /api/clip/links", () => {
  const list = (proves = false) =>
    callRoute(listClipLinks, { slug: "my-clip" }, { method: "GET", headers: proofHeaders(proves) });

  it("lists the clip's links to anyone with its name, as it keeps them", async () => {
    world.owner = false;
    world.current = clipRow({ clip_links: [linkRow(OLD_LINK), linkRow(FIRST_LINK, "write")] });
    expect(await (await list()).json()).toEqual({
      links: [
        { linkId: OLD_LINK, kind: "read", secret: PLAIN, keyId: null },
        { linkId: FIRST_LINK, kind: "write", secret: PLAIN, keyId: null },
      ],
    });
  });

  // [the clip, whether the request proves its key, outcome]: `readLinks`, through `canDo`.
  it.each<[string, Partial<WholeClip>, boolean, string]>([
    ["an encrypted clip, without its key", IN_SLOTS, false, "keyRequired"],
    ["an encrypted clip, with its key", IN_SLOTS, true, "ok"],
    ["a clip that burns after reading", { burn_after_read: true }, false, "deniedReadFiles"],
  ])("answers a stranger on %s: %s", async (_, row, proves, outcome) => {
    world.owner = false;
    world.current = clipRow(row);
    expect(await outcomeOf(await list(proves))).toBe(outcome);
  });

  it("refuses a name with no clip as notFound", async () => {
    world.current = null;
    expect(await outcomeOf(await list())).toBe("notFound");
  });
});
