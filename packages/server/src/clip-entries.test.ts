import type { LinkKind } from "@copypaste/core/access";
import { MAX_PENDING_ENTRIES } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import type { ClipLinkRow } from "@copypaste/db/rows";
import {
  CLIP_CREATED_AT_HEADER,
  CLIP_LINK_HEADER,
  ClipEntriesResponse,
  ClipInboxResponse,
  clipLinkHeader,
  IDEMPOTENCY_KEY_HEADER,
} from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import { callRoute, clipRow, IN_SLOTS, proofHeaders } from "./test/clip-fixtures.ts";
import { resetWorld, spentKey, world } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));
vi.mock("./announce.ts", async () => (await import("./test/clip-route-world.ts")).announceDoubles);

const deps = testDeps();
const { getInboxByLink, sendEntryByLink, listClipEntries, dropClipEntries } = createApiRoutes(deps);

const READ_TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const WRITE_TOKEN = "1hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const READ_LINK = "66666666-6666-4666-8666-000000000001";
const WRITE_LINK = "66666666-6666-4666-8666-000000000002";
const KEY = "99999999-9999-4999-8999-999999999999";
const OTHER_KEY = "99999999-9999-4999-8999-999999999998";
const SEALED = "QUJD";
const ENTRIES_CHANGED = { event: "entries-changed", payload: {} };

const linkRow = (link_id: string, kind: LinkKind, key_id: string | null): ClipLinkRow => ({
  link_id,
  kind,
  secret: "AbC_-9xyzXYZ0123456789",
  key_id,
});

/** A clip under the name holding a read-only and a write-only link, each by its token. */
function linkedClip(overrides: Parameters<typeof clipRow>[0] = {}) {
  const keyId = overrides.key_id ?? null;
  const links = [linkRow(READ_LINK, "read", keyId), linkRow(WRITE_LINK, "write", keyId)];
  world.current = clipRow({ clip_links: links, ...overrides });
  world.linkTokens.set(hashSecret(READ_TOKEN), READ_LINK);
  world.linkTokens.set(hashSecret(WRITE_TOKEN), WRITE_LINK);
  if (keyId !== null) world.entryKeyMacs.set(WRITE_LINK, SAVE_CASE.entryKeyMac);
}

/** The links `linkedClip` gives a clip under the key `keyId`, as its devices read them. */
const linksHeld = (keyId: string | null) =>
  [linkRow(READ_LINK, "read", keyId), linkRow(WRITE_LINK, "write", keyId)].map((row) => ({
    linkId: row.link_id,
    kind: row.kind,
    secret: row.secret,
    keyId: row.key_id,
  }));

/** An encrypted clip's columns, its entry public key among them. */
const ENCRYPTED = { ...IN_SLOTS, entry_public_key: SAVE_CASE.entryKey.publicKey };

/** The headers a link's holder names the clip by: `kind`'s part and `token`. */
const asLink = (kind: LinkKind = "write", token = WRITE_TOKEN) => ({
  [CLIP_LINK_HEADER]: clipLinkHeader(kind, token),
});

const inbox = (headers: Record<string, string> = asLink()) =>
  callRoute(getInboxByLink, {}, { method: "GET", headers });

/** Sends `body` by the write-only link, under `KEY` unless told another key, or none. */
const send = (
  body: unknown = { keyId: null, entry: "sent in" },
  { key = KEY, headers = asLink() }: { key?: string | null; headers?: Record<string, string> } = {},
) =>
  callRoute(
    sendEntryByLink,
    {},
    { body, headers: { ...headers, ...(key === null ? {} : { [IDEMPOTENCY_KEY_HEADER]: key }) } },
  );

const list = (headers: Record<string, string> = {}) =>
  callRoute(listClipEntries, { slug: "my-clip" }, { method: "GET", headers });

const drop = (
  query = "through=1&count=1",
  headers: Record<string, string> = { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt },
) => callRoute(dropClipEntries, { slug: "my-clip" }, { method: "DELETE", headers, query });

/** What the route responded with: "ok", or the refusal's code (else "invalid" and its status). */
async function outcomeOf(res: Response) {
  const answer = (await res.json()) as { code?: string };
  if (res.ok) return "ok";
  return answer.code ?? `invalid ${res.status}`;
}

/** Has the clip hold an entry for each of `texts`, as sent in that order. */
function holdEntries(texts: readonly string[], keyId: string | null = null) {
  world.entries = texts.map((entry, i) => ({ seq: i + 1, key_id: keyId, entry }));
  world.entrySeq = texts.length;
  world.current = world.current && { ...world.current, pending_entries: texts.length };
}

beforeEach(resetWorld);

describe("GET /api/clip/by-link/inbox", () => {
  it("tells a write-only link's holder an unencrypted clip takes entries as written", async () => {
    linkedClip({ kept_while_used: true, kept_days: 7 });
    const res = await inbox();
    expect(res.status).toBe(200);
    const answer = await res.json();
    expect(v.parse(ClipInboxResponse, answer)).toStrictEqual(answer);
    expect(answer).toEqual({ inbox: { keyId: null, entryPublicKey: null, entryKeyMac: null } });
    // Asking is no use of the clip: nothing renews it.
    expect(world.renewedByLinks).toEqual([]);
    expect(world.renewedFor).toEqual([]);
  });

  it("gives an encrypted clip's entry public key and the link's own code of it", async () => {
    linkedClip(ENCRYPTED);
    expect(await (await inbox()).json()).toEqual({
      inbox: {
        keyId: SAVE_CASE.keyId,
        entryPublicKey: SAVE_CASE.entryKey.publicKey,
        entryKeyMac: SAVE_CASE.entryKeyMac,
      },
    });
  });

  it.each([
    ["a read-only link, which sends nothing", asLink("read", READ_TOKEN), "deniedByLink"],
    ["a token no link has", asLink("write", READ_TOKEN.replace("0", "2")), "linkGone"],
    ["a write-only link's token named as a read-only link's", asLink("read"), "linkGone"],
    ["no link named", {}, "invalid 400"],
  ])("refuses %s", async (_, headers, outcome) => {
    linkedClip();
    expect(await outcomeOf(await inbox(headers))).toBe(outcome);
  });

  it("refuses a link of a clip that ended as gone", async () => {
    linkedClip({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await outcomeOf(await inbox())).toBe("linkGone");
  });
});

describe("POST /api/clip/by-link/entries", () => {
  it("keeps the entry apart from the text, moving no version, and tells the clip's devices", async () => {
    linkedClip({ kept_while_used: true, kept_days: 7 });
    const before = world.current;
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: true });
    expect(world.entries).toEqual([{ seq: 1, key_id: null, entry: "sent in" }]);
    expect(world.current).toEqual({ ...before, pending_entries: 1 });
    // Sending is no use of the clip: a link's holder can't keep it alive.
    expect(world.renewedByLinks).toEqual([]);
    expect(world.announced).toEqual([ENTRIES_CHANGED]);
    expect(world.announcedTo).toMatchObject([{ slug: "my-clip", clip: { id: clipRow().id } }]);
    expect(world.applied.get(KEY)).toEqual({
      clipId: clipRow().id,
      kind: "send_entry",
      version: clipRow().version,
      answer: { entry: 1 },
    });
  });

  it("keeps an entry sealed to an encrypted clip's key under that key", async () => {
    linkedClip(ENCRYPTED);
    expect(await outcomeOf(await send({ keyId: SAVE_CASE.keyId, entry: SEALED }))).toBe("ok");
    expect(world.entries).toEqual([{ seq: 1, key_id: SAVE_CASE.keyId, entry: SEALED }]);
  });

  it("refuses an entry without an Idempotency-Key, which a retry would send twice", async () => {
    linkedClip();
    expect(await outcomeOf(await send(undefined, { key: null }))).toBe("invalid 400");
    expect(world.entries).toEqual([]);
  });

  it("answers a retry as sent from its record, sending nothing twice, the link gone or not", async () => {
    linkedClip();
    await send();
    world.announced.length = 0;
    expect(await (await send()).json()).toEqual({ sent: true });
    world.current = world.current && { ...world.current, clip_links: [] };
    expect(await (await send()).json()).toEqual({ sent: true });
    expect(world.entries).toHaveLength(1);
    expect(world.announced).toEqual([]);
  });

  it("answers a copy that waited while its first sent the entry as sent, telling no one twice", async () => {
    linkedClip();
    // The first copy commits after this one's lookup found no record of it.
    world.appliedLookups = [null];
    world.applied.set(KEY, {
      clipId: clipRow().id,
      kind: "send_entry",
      version: 1,
      answer: { entry: 7 },
    });
    expect(await (await send()).json()).toEqual({ sent: true });
    expect(world.entries).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it("takes another write's record under the key for no entry sent", async () => {
    linkedClip();
    world.applied.set(KEY, {
      clipId: clipRow().id,
      kind: "add_link",
      version: 1,
      answer: { link_id: "l1" },
    });
    expect(await outcomeOf(await send())).toBe("ok");
    expect(world.entries).toHaveLength(1);
  });

  it.each([
    ["by a read-only link", asLink("read", READ_TOKEN), "deniedByLink"],
    ["by a token no link has", asLink("write", READ_TOKEN.replace("0", "2")), "linkGone"],
    ["naming no link", {}, "invalid 400"],
  ])("refuses an entry %s, keeping nothing", async (_, headers, outcome) => {
    linkedClip();
    expect(await outcomeOf(await send(undefined, { headers }))).toBe(outcome);
    expect(world.entries).toEqual([]);
    expect(world.authorized).toEqual([]);
  });

  it("refuses an entry to a clip deleted while it was sent", async () => {
    linkedClip();
    world.beforeWrite = () => {
      world.current = null;
    };
    expect(await outcomeOf(await send())).toBe("linkGone");
    expect(world.entries).toEqual([]);
  });

  it("refuses an entry once its link was turned off while it was sent", async () => {
    linkedClip();
    world.beforeWrite = () => {
      world.current = world.current && { ...world.current, clip_links: [] };
      world.linkTokens.clear();
    };
    expect(await outcomeOf(await send())).toBe("linkGone");
    expect(world.entries).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it.each([
    ["as written to an encrypted clip", ENCRYPTED, { keyId: null, entry: "plain" }],
    [
      "sealed to another key than the clip's",
      ENCRYPTED,
      { keyId: SAVE_CASE.newKeyId, entry: SEALED },
    ],
    ["sealed, to an unencrypted clip", {}, { keyId: SAVE_CASE.keyId, entry: SEALED }],
  ])("refuses an entry %s as under another key", async (_, row, body) => {
    linkedClip(row);
    expect(await outcomeOf(await send(body))).toBe("encryption");
    expect(world.entries).toEqual([]);
  });

  it(`refuses an entry once the clip holds ${MAX_PENDING_ENTRIES}, as full`, async () => {
    linkedClip();
    holdEntries(Array.from({ length: MAX_PENDING_ENTRIES - 1 }, () => "x"));
    expect(await outcomeOf(await send())).toBe("ok");
    const res = await send(undefined, { key: KEY.replace("9", "8") });
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("entriesFull");
    expect(world.entries).toHaveLength(MAX_PENDING_ENTRIES);
  });

  it.each([
    ["no entry", { keyId: null }],
    ["an empty entry", { keyId: null, entry: "" }],
    ["an entry under a key that isn't sealed", { keyId: SAVE_CASE.keyId, entry: "not sealed!" }],
  ])("refuses %s as malformed", async (_, body) => {
    linkedClip();
    expect(await outcomeOf(await send(body))).toBe("invalid 400");
    expect(world.entries).toEqual([]);
  });

  it("spends an entry's bytes from its sender's address, and stores none past its day", async () => {
    linkedClip();
    world.addressBudgets = {
      header: "x-forwarded-for",
      dailyFileBytes: 0,
      dailyClipBytes: 7,
      dailyRewriteBytes: 0,
      dailyReadBytes: 1_000_000,
      siteDailyReadBytes: null,
    };
    const headers = { ...asLink(), "x-forwarded-for": "203.0.113.7" };
    expect(await outcomeOf(await send({ keyId: null, entry: "sent in" }, { headers }))).toBe("ok");
    expect([...world.spent]).toEqual([[spentKey("clips", "203.0.113.7"), 7]]);
    const again = await send({ keyId: null, entry: "!" }, { headers, key: OTHER_KEY });
    expect(again.status).toBe(409);
    expect(await outcomeOf(again)).toBe("addressBudgetSpent");
    expect(world.entries.map((e) => e.entry)).toEqual(["sent in"]);
    expect(world.announced).toEqual([ENTRIES_CHANGED]);
  });
});

describe("GET /api/clip/entries", () => {
  it("lists the clip's entries, oldest first, to one who may edit it", async () => {
    linkedClip();
    holdEntries(["one", "two"]);
    const res = await list();
    expect(res.status).toBe(200);
    const answer = await res.json();
    expect(v.parse(ClipEntriesResponse, answer)).toStrictEqual(answer);
    expect(answer).toEqual({
      entryKey: null,
      entries: [
        { seq: 1, keyId: null, entry: "one" },
        { seq: 2, keyId: null, entry: "two" },
      ],
      links: linksHeld(null),
    });
    // Reading them is no load of the clip: nothing renews it.
    expect(world.renewedFor).toEqual([]);
  });

  it("gives one proving an encrypted clip's key its entry key pair, the private key wrapped", async () => {
    linkedClip(ENCRYPTED);
    holdEntries([SEALED], SAVE_CASE.keyId);
    expect(await (await list(proofHeaders(true))).json()).toEqual({
      entryKey: { keyId: SAVE_CASE.keyId, ...SAVE_CASE.entryKey },
      entries: [{ seq: 1, keyId: SAVE_CASE.keyId, entry: SEALED }],
      // Each as the clip keeps it, its secret sealed: what its key holder checks an entry by.
      links: linksHeld(SAVE_CASE.keyId),
    });
  });

  // [who, the clip, its headers, outcome]: `edit`, through `canDo`.
  it.each([
    ["one proving none of an encrypted clip's key", ENCRYPTED, {}, "keyRequired"],
    ["a stranger to a burn-after-read clip", { burn_after_read: true }, {}, "deniedEdit"],
  ])("refuses %s", async (_, row, headers, outcome) => {
    world.current = clipRow(row);
    holdEntries(["one"]);
    expect(await outcomeOf(await list(headers))).toBe(outcome);
  });

  it("finds no clip under a free name", async () => {
    world.current = null;
    expect(await outcomeOf(await list())).toBe("notFound");
  });

  it("finds no clip once it was deleted while its entries were read", async () => {
    linkedClip();
    world.beforeWrite = () => {
      world.current = null;
    };
    expect(await outcomeOf(await list())).toBe("notFound");
  });
});

describe("DELETE /api/clip/entries", () => {
  it("drops the entries named, moving no version, and tells the clip's devices", async () => {
    linkedClip();
    holdEntries(["one", "two", "three"]);
    const version = world.current?.version;
    const res = await drop("through=2&count=2");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pendingEntries: 1 });
    expect(world.entries).toEqual([{ seq: 3, key_id: null, entry: "three" }]);
    expect(world.current).toMatchObject({ version, pending_entries: 1 });
    expect(world.announced).toEqual([ENTRIES_CHANGED]);
  });

  it("tells of a drop on the channels the clip moved to while it was asked", async () => {
    linkedClip();
    holdEntries(["one"]);
    // Its read-only link is turned off between the route's read and its write.
    world.beforeWrite = () => {
      const kept = world.current?.clip_links.filter((l) => l.link_id !== READ_LINK) ?? [];
      world.current = world.current && { ...world.current, clip_links: kept };
    };
    expect(await outcomeOf(await drop())).toBe("ok");
    expect(world.announcedTo).toEqual([
      { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: false } },
    ]);
  });

  it("says the entries changed once another device took any of them, dropping none", async () => {
    linkedClip();
    holdEntries(["two"]);
    world.entries = [{ seq: 2, key_id: null, entry: "two" }];
    const res = await drop("through=2&count=2");
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("entriesChanged");
    expect(world.entries).toHaveLength(1);
    expect(world.announced).toEqual([]);
  });

  it.each([
    ["one proving none of an encrypted clip's key", ENCRYPTED, "keyRequired"],
    ["a stranger to a burn-after-read clip", { burn_after_read: true }, "deniedEdit"],
  ])("refuses %s, dropping none", async (_, row, outcome) => {
    world.current = clipRow(row);
    holdEntries(["one"]);
    expect(await outcomeOf(await drop())).toBe(outcome);
    expect(world.entries).toHaveLength(1);
  });

  it("drops nothing of a clip deleted while it was asked", async () => {
    linkedClip();
    holdEntries(["one"]);
    world.beforeWrite = () => {
      world.current = null;
    };
    expect(await outcomeOf(await drop())).toBe("notFound");
  });

  it("checks again a clip that turned burn-after-read meanwhile, and refuses a stranger then", async () => {
    linkedClip();
    holdEntries(["one"]);
    world.beforeWrite = () => {
      world.current = world.current && { ...world.current, burn_after_read: true };
    };
    expect(await outcomeOf(await drop())).toBe("deniedEdit");
    expect(world.entries).toHaveLength(1);
  });

  it("refuses a drop naming a clip the name no longer holds as replaced", async () => {
    linkedClip();
    holdEntries(["one"]);
    const headers = { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.otherCreatedAt };
    expect(await outcomeOf(await drop(undefined, headers))).toBe("replaced");
    expect(world.entries).toHaveLength(1);
  });

  it.each([
    ["no clip named by when it was made", "through=1&count=1", {}],
    ["no entries named", "", { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt }],
    ["a count of none", "through=1&count=0", { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt }],
    ["what isn't a number", "through=x&count=1", { [CLIP_CREATED_AT_HEADER]: SAVE_CASE.createdAt }],
  ])("refuses %s as malformed", async (_, query, headers) => {
    linkedClip();
    holdEntries(["one"]);
    expect(await outcomeOf(await drop(query, headers))).toBe("invalid 400");
    expect(world.entries).toHaveLength(1);
  });
});
