import type { LinkKind } from "@copypaste/core/access";
import type * as DbModule from "@copypaste/db/queries";
import type { ClipLinkRow } from "@copypaste/db/rows";
import { CLIP_LINK_HEADER, clipLinkHeader, LinkedClip } from "@copypaste/protocol/api";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import { channelMark, clipTopics } from "./live-sync/channel-topics.ts";
import { callRoute, clipRow, fileRow, IN_SLOTS, pendingFileRow } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { testDeps, testLiveSync } from "./test/test-deps.ts";

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));

const deps = testDeps();
const liveSync = testLiveSync();
const { getClipByLink, grantRealtimeByLink, getFileUrlByLink } = createApiRoutes(deps);

const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const OTHER_TOKEN = "1hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const READ_LINK = "66666666-6666-4666-8666-000000000001";
const WRITE_LINK = "66666666-6666-4666-8666-000000000002";
const FILE_ID = "33333333-3333-4333-8333-333333333333";

const linkRow = (link_id: string, kind: LinkKind): ClipLinkRow => ({
  link_id,
  kind,
  secret: "AbC_-9xyzXYZ0123456789",
  key_id: null,
});

const LINKS = [linkRow(READ_LINK, "read"), linkRow(WRITE_LINK, "write")];

/** A clip under the name holding a read-only and a write-only link, `TOKEN` the read-only one's. */
function linkedClip(overrides: Parameters<typeof clipRow>[0] = {}) {
  world.current = clipRow({ clip_links: LINKS, ...overrides });
  world.linkTokens.set(hashSecret(TOKEN), READ_LINK);
  world.linkTokens.set(hashSecret(OTHER_TOKEN), WRITE_LINK);
}

/** A JWT's claims, unverified. */
const claimsOf = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as Record<
    string,
    unknown
  >;

/** The headers a link's holder names the clip by: `kind`'s part and `token`. */
const asLink = (kind: LinkKind = "read", token = TOKEN) => ({
  [CLIP_LINK_HEADER]: clipLinkHeader(kind, token),
});

const get = (headers: Record<string, string> = asLink()) =>
  callRoute(getClipByLink, {}, { method: "GET", headers });

const grant = (headers: Record<string, string> = asLink()) =>
  callRoute(grantRealtimeByLink, {}, { headers });

const fileUrl = (headers: Record<string, string> = asLink(), fileId = FILE_ID) =>
  callRoute(getFileUrlByLink, { fileId }, { method: "GET", headers });

/** What the route responded with: "ok", or the refusal's code (else "invalid" and its status). */
async function outcomeOf(res: Response) {
  const answer = (await res.json()) as { code?: string };
  if (res.ok) return "ok";
  return answer.code ?? `invalid ${res.status}`;
}

beforeEach(() => {
  resetWorld();
  deps.liveSync = () => liveSync;
});

describe("GET /api/clip/by-link", () => {
  it("answers a read-only link with the clip as its holder reads it, renewing it", async () => {
    linkedClip({
      kept_while_used: true,
      kept_days: 7,
      clip_files: [fileRow({ id: FILE_ID })],
      clip_updates: [{ seq: 1, crdt_update: "update" }],
    });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("vary")).toContain(CLIP_LINK_HEADER);
    const { clip } = (await res.json()) as { clip: unknown };
    expect(v.parse(LinkedClip, clip)).toStrictEqual(clip);
    expect(clip).toEqual({
      content: "hello",
      state: null,
      updates: ["update"],
      encrypted: false,
      keyId: null,
      version: 1,
      createdAt: clipRow().created_at,
      updatedAt: clipRow().updated_at,
      expiresAt: null,
      files: [expect.objectContaining({ id: FILE_ID })],
      channel: channelMark({ ...clipRow(), clip_links: LINKS }),
      readSlot: null,
    });
    // Renewed by the link, as its holder reads it; never by the clip's name.
    expect(world.renewedFor).toEqual([]);
    expect(world.renewedByLinks).toEqual([READ_LINK]);
  });

  it("renews nothing for a grant or a file's link, which no load by the name renews either", async () => {
    linkedClip({ kept_while_used: true, kept_days: 7, clip_files: [fileRow({ id: FILE_ID })] });
    expect(await outcomeOf(await grant())).toBe("ok");
    expect(await outcomeOf(await fileUrl())).toBe("ok");
    expect(world.renewedByLinks).toEqual([]);
  });

  it("renews nothing for a write-only link's holder, which only sends into the clip", async () => {
    linkedClip({ kept_while_used: true, kept_days: 7 });
    expect(await outcomeOf(await get(asLink("write", OTHER_TOKEN)))).toBe("deniedByLink");
    expect(world.renewedByLinks).toEqual([]);
  });

  it("answers an encrypted clip's text sealed, naming its key, its read slot and none of its slots", async () => {
    linkedClip({ ...IN_SLOTS, content: "sealed" });
    const readSlot = `${"C".repeat(78)}==`;
    world.readSlots.set(READ_LINK, readSlot);
    const { clip } = (await (await get()).json()) as { clip: Record<string, unknown> };
    expect(clip).toMatchObject({
      content: "sealed",
      encrypted: true,
      keyId: IN_SLOTS.key_id,
      readSlot,
    });
    expect(clip).not.toHaveProperty("keySlots");
  });

  // [case, the clip's state, the headers sent, the refusal]
  it.each<[string, () => void, Record<string, string>, string]>([
    ["a token no link has", () => linkedClip(), asLink("read", "x".repeat(43)), "linkGone"],
    ["a link turned off", () => linkedClip({ clip_links: [] }), asLink(), "linkGone"],
    [
      "a link of a clip that expired",
      () => linkedClip({ expires_at: "2000-01-01T00:00:00.000Z" }),
      asLink(),
      "linkGone",
    ],
    ["a link named as of the other kind", () => linkedClip(), asLink("write"), "linkGone"],
    ["a write-only link", () => linkedClip(), asLink("write", OTHER_TOKEN), "deniedByLink"],
    ["no link named", () => linkedClip(), {}, "invalid 400"],
    ["a link's header malformed", () => linkedClip(), { [CLIP_LINK_HEADER]: "r1x" }, "invalid 400"],
  ])("refuses %s as %s", async (_, given, headers, outcome) => {
    given();
    expect(await outcomeOf(await get(headers))).toBe(outcome);
  });
});

describe("POST /api/clip/by-link/realtime", () => {
  it("grants a read-only link's holder the clip's channel to watch and its events", async () => {
    linkedClip();
    const res = await grant();
    const answer = (await res.json()) as Record<string, unknown> & { token: string };
    const topics = clipTopics(
      { slug: "my-clip", clip: { ...clipRow(), key_id: null, clip_links: LINKS } },
      liveSync.topicSecret(),
    );
    expect(answer).toEqual({
      watchTopic: topics.topic,
      eventsTopic: topics.eventsTopic,
      forClip: {
        createdAt: clipRow().created_at,
        keyId: null,
        channel: channelMark({ ...clipRow(), clip_links: LINKS }),
      },
      token: expect.any(String),
      expiresAt: expect.any(Number),
      issuedAt: expect.any(Number),
    });
    const claims = claimsOf(answer.token);
    expect(claims).toMatchObject({
      clip_watch_topic: topics.topic,
      clip_events_topic: topics.eventsTopic,
    });
    expect(claims).not.toHaveProperty("clip_topic");
  });

  it("refuses a write-only link as deniedByLink, and answers 503 without live sync", async () => {
    linkedClip();
    expect(await outcomeOf(await grant(asLink("write", OTHER_TOKEN)))).toBe("deniedByLink");
    deps.liveSync = () => null;
    expect(await outcomeOf(await grant())).toBe("liveSyncUnavailable");
  });

  it("refuses a link turned off as linkGone", async () => {
    linkedClip({ clip_links: [] });
    expect(await outcomeOf(await grant())).toBe("linkGone");
  });
});

describe("GET /api/clip/by-link/files/[fileId]", () => {
  it("answers a read-only link with a download link for an uploaded file", async () => {
    linkedClip({ clip_files: [fileRow({ id: FILE_ID })] });
    const res = await fileUrl();
    expect(await res.json()).toEqual({ url: expect.stringContaining("http") });
  });

  it("refuses it as filesOff on a host that runs without a file store", async () => {
    world.hasFileStore = false;
    linkedClip({ clip_files: [fileRow({ id: FILE_ID })] });
    expect(await outcomeOf(await fileUrl())).toBe("filesOff");
    expect(world.downloadLinks).toEqual([]);
  });

  it.each<[string, () => void, Record<string, string>, string, string]>([
    [
      "a write-only link",
      () => linkedClip({ clip_files: [fileRow({ id: FILE_ID })] }),
      asLink("write", OTHER_TOKEN),
      FILE_ID,
      "deniedByLink",
    ],
    [
      "a file not uploaded yet",
      () => linkedClip({ clip_files: [pendingFileRow({ id: FILE_ID })] }),
      asLink(),
      FILE_ID,
      "fileNotFound",
    ],
    ["a file id that isn't one", () => linkedClip(), asLink(), "f1", "invalid 400"],
  ])("refuses %s", async (_, given, headers, fileId, outcome) => {
    given();
    expect(await outcomeOf(await fileUrl(headers, fileId))).toBe(outcome);
  });
});
