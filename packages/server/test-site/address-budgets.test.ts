import { type IdempotencyKey, sendUntilAnswered } from "@copypaste/client/outbox";
import { CLIP_ROW_BYTES, DATABASE_FULL_SHARE } from "@copypaste/core/limits";
import { one } from "@copypaste/db/test-db";
import { describe, expect, it } from "vitest";
import { deviceApi, SITE_ORIGIN, setupTestSite } from "./test-site.ts";

const { site, stored, failNext } = setupTestSite();

/** The device under test. */
const device = () => deviceApi(SITE_ORIGIN);

/** The refusal of a write past its address's day, as the client reads it. */
const SPENT = { status: 409, code: "addressBudgetSpent" };
const META = { name: "a.txt", mime: "text/plain", keyId: null, wrappedKey: null };
/** What registering `META` spends of what clips store: its rows, its name and its type. */
const META_ROW_BYTES = CLIP_ROW_BYTES + META.name.length + META.mime.length;

const create = (api = device(), slug = "my-clip", content = "hello") =>
  sendUntilAnswered((idempotencyKey) =>
    api.save(slug, { content, createOnly: true }, { idempotencyKey }),
  );

/** The clip a test made, as it is now. */
type MadeClip = { slug: string; createdAt: string; version: number };

/** A save of `content` over the clip as `clip` names it, which must still exist. */
const textOver = (clip: { version: number; createdAt: string }, content: string | undefined) => ({
  ...(content === undefined ? {} : { content }),
  baseVersion: clip.version,
  baseCreatedAt: clip.createdAt,
  mustExist: true as const,
});

/**
 * Holds each address to `clips` bytes added to clips, `files` bytes of uploads and `rewrites`
 * bytes of whole saves a day, and to `reads` of reads, its own and the whole site's.
 */
const holdAddressesTo = (
  clips: number,
  files = 1_000_000,
  rewrites = 1_000_000,
  reads: { address: number; whole: number | null } = { address: 1_000_000, whole: null },
) => {
  site.addressBudgets = {
    dailyClipBytes: clips,
    dailyFileBytes: files,
    dailyRewriteBytes: rewrites,
    dailyReadBytes: reads.address,
    siteDailyReadBytes: reads.whole,
  };
};

/** What every address spent today of each kind, as the database holds it. */
const spent = () =>
  one<{ clips: number; files: number }>(
    `select coalesce(sum(spent) filter (where kind = 'clips'), 0)::int as clips,
       coalesce(sum(spent) filter (where kind = 'files'), 0)::int as files
     from address_budgets`,
  );

describe("a site that holds each address to a day's budget", () => {
  it("makes a clip within the budget, spending its text and its row", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5);
    await create();
    expect(await stored("my-clip")).toMatchObject({ content: "hello" });
    expect(await spent()).toEqual({ clips: CLIP_ROW_BYTES + 5, files: 0 });
  });

  it("makes no clip a byte past it", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 4);
    await expect(create()).rejects.toMatchObject(SPENT);
    expect(await stored("my-clip")).toBeNull();
  });

  it("refuses text that makes a clip larger, and takes text that doesn't", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5);
    const api = device();
    const { clip } = await create(api);
    const longer = textOver(clip, "hello!");
    await expect(api.saveText("my-clip", longer)).rejects.toMatchObject(SPENT);
    expect(await stored("my-clip")).toMatchObject({ content: "hello", version: 1 });
    const same = textOver(clip, "HELLO");
    await expect(api.saveText("my-clip", same)).resolves.toMatchObject({ created: false });
    expect(await stored("my-clip")).toMatchObject({ content: "HELLO", version: 2 });
  });

  it("refuses a save of the whole text once its day of them is spent, larger or not", async () => {
    holdAddressesTo(1_000_000, 0, 10);
    const api = device();
    const { clip } = await create(api);
    const again = await api.saveText("my-clip", textOver(clip, "HELLO"));
    const last = await api.saveText("my-clip", textOver(again.clip, "hello"));
    const shorter = textOver(last.clip, "h");
    await expect(api.saveText("my-clip", shorter)).rejects.toMatchObject(SPENT);
    expect(await stored("my-clip")).toMatchObject({ content: "hello", version: 3 });
    const append = { ...textOver(last.clip, undefined), update: "dQ==", expectKeyId: null };
    await expect(api.append("my-clip", append)).resolves.toMatchObject({ created: false });
  });

  it("refuses an appended update past it, storing none", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5 + 3);
    const api = device();
    const { clip } = await create(api);
    const append = { ...textOver(clip, undefined), update: "dQ==", expectKeyId: null };
    await expect(api.append("my-clip", append)).rejects.toMatchObject(SPENT);
    expect(await stored("my-clip")).toMatchObject({ version: 1 });
    holdAddressesTo(CLIP_ROW_BYTES + 5 + 4);
    await expect(api.append("my-clip", append)).resolves.toMatchObject({ created: false });
    expect(await spent()).toMatchObject({ clips: CLIP_ROW_BYTES + 5 + 4 });
  });

  it("registers an upload within its day of uploads, and none past it", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5 + 2 * META_ROW_BYTES, 5);
    const api = device();
    const { clip } = await create(api);
    await api.uploadFile(clip, META, new Blob(["bytes"]));
    expect(await spent()).toMatchObject({ files: 5 });
    await expect(api.uploadFile(clip, META, new Blob(["x"]))).rejects.toMatchObject(SPENT);
    expect(await one("select count(*)::int as n from clip_files")).toEqual({ n: 1 });
  });

  it("registers no upload whose rows its day of what clips store has no room for", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5 + META_ROW_BYTES - 1);
    const api = device();
    const { clip } = await create(api);
    await expect(api.uploadFile(clip, META, new Blob(["bytes"]))).rejects.toMatchObject(SPENT);
    expect(await spent()).toEqual({ clips: CLIP_ROW_BYTES + 5, files: 0 });
  });

  it("gives each address a budget of its own", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5);
    await create();
    await expect(create(device(), "another")).rejects.toMatchObject(SPENT);
    site.address = "203.0.113.8";
    await create(device(), "another");
    expect(await stored("another")).toMatchObject({ content: "hello" });
  });

  it("spends once for a create whose response was lost", async () => {
    holdAddressesTo(CLIP_ROW_BYTES + 5);
    failNext("PUT", "/api/clip", "answerLost");
    await create();
    expect(await spent()).toEqual({ clips: CLIP_ROW_BYTES + 5, files: 0 });
  });
});

describe("a site that reads no address", () => {
  it("keeps no budget", async () => {
    const api = device();
    const { clip } = await create(api);
    await api.uploadFile(clip, META, new Blob(["bytes"]));
    expect(await one("select count(*)::int as n from address_budgets")).toEqual({ n: 0 });
  });
});

describe("a database as large as it may get", () => {
  /** The limit the database, as large as it is now, holds exactly `DATABASE_FULL_SHARE` of. */
  const limitFilledNow = async () => {
    const { bytes } = await one<{ bytes: number }>(
      "select copypaste.database_size_bytes()::float8 as bytes",
    );
    return bytes / DATABASE_FULL_SHARE;
  };

  it("makes no new clip, and still saves one that exists", async () => {
    const api = device();
    const { clip } = await create(api);
    site.databaseSizeLimitBytes = 1;
    await expect(create(api, "another")).rejects.toMatchObject({ status: 409, code: "siteFull" });
    expect(await stored("another")).toBeNull();
    const text = textOver(clip, "hello again");
    await expect(api.saveText("my-clip", text)).resolves.toMatchObject({ created: false });
  });

  it("refuses from its share of the limit, and not below it", async () => {
    const limit = await limitFilledNow();
    site.databaseSizeLimitBytes = limit;
    await expect(create()).rejects.toMatchObject({ code: "siteFull" });
    // A clip's row adds far less than this to the database.
    site.databaseSizeLimitBytes = limit * 2;
    await create();
    expect(await stored("my-clip")).toMatchObject({ content: "hello" });
  });

  it("says a name is taken, not that the site is full", async () => {
    await create(deviceApi());
    site.databaseSizeLimitBytes = 1;
    await expect(create()).rejects.toMatchObject({ code: "nameTaken" });
  });
});

describe("a site that holds each address to a day of reads", () => {
  const READS_SPENT = { status: 409, code: "addressReadsSpent" };
  const SITE_SPENT = { status: 409, code: "siteReadsSpent" };
  const KEY = "66666666-6666-4666-8666-666666666666" as IdempotencyKey;

  /** Holds each address to `address` bytes of reads a day, and the site to `whole`. */
  const holdReadsTo = (address: number, whole: number | null = null) =>
    holdAddressesTo(1_000_000, 1_000_000, 1_000_000, { address, whole });

  /** What every address was sent today. */
  const sentToday = () =>
    one<{ bytes: number }>(
      "select coalesce(sum(spent), 0)::int as bytes from address_budgets where kind = 'reads'",
    ).then((r) => r.bytes);

  it("sends a clip within the day, and no byte past it, until another address asks", async () => {
    await create(deviceApi());
    holdReadsTo(1_000_000);
    await device().get("my-clip");
    holdReadsTo(2 * (await sentToday()));
    expect((await device().get("my-clip")).clip).toMatchObject({ content: "hello" });
    await expect(device().get("my-clip")).rejects.toMatchObject(READS_SPENT);
    site.address = "203.0.113.8";
    await expect(device().get("my-clip")).resolves.toBeDefined();
  });

  it("sends none to any address once the site sent its day's worth", async () => {
    await create(deviceApi());
    holdReadsTo(1_000_000);
    await device().get("my-clip");
    holdReadsTo(1_000_000, await sentToday());
    site.address = "203.0.113.8";
    await expect(device().get("my-clip")).rejects.toMatchObject(SITE_SPENT);
  });

  it("saves, answers as unchanged and deletes a clip of many files once the site's day is spent", async () => {
    const api = device();
    const { clip } = await create(api);
    for (let i = 0; i < 3; i++) {
      const name = `Screenshot 2026-12-11 at 15.35.0${i}.png`;
      await api.uploadFile(clip, { ...META, name }, new Blob(["bytes"]));
    }
    const { version } = (await api.get("my-clip")).clip;
    holdReadsTo(1_000_000, 1);
    const held = { createdAt: clip.createdAt, version, isOwner: true };
    expect(await api.getIfChanged("my-clip", held)).toBeNull();
    const now = { version, createdAt: clip.createdAt };
    const append = { ...textOver(now, undefined), update: "dQ==", expectKeyId: null };
    await expect(api.append("my-clip", append)).resolves.toMatchObject({ missed: [] });
    await sendUntilAnswered((idempotencyKey) => api.remove(clip, { idempotencyKey }));
    expect(await stored("my-clip")).toBeNull();
  });

  const readToken = "r".repeat(43);
  const writeToken = "w".repeat(43);
  const linkOf = (kind: "read" | "write", token: string) => ({
    linkId: crypto.randomUUID(),
    kind,
    token,
    secret: "AbC_-9xyzXYZ0123456789",
    readSlot: null,
    entryKeyMac: null,
    replaces: null,
  });

  /** Every way a clip's text leaves the server, asked once the clip was set up for it. */
  it.each<[string, (api: ReturnType<typeof device>, clip: MadeClip) => Promise<unknown>]>([
    ["a load", (api) => api.get("my-clip")],
    [
      "a load of a clip that moved on",
      (api, clip) => api.getIfChanged("my-clip", { ...clip, version: 0, isOwner: true }),
    ],
    [
      "a load of a clip sealed to the asker",
      async (_api, clip) => {
        await one("update clips set burn_after_read = true where id = id returning 1 as done");
        return deviceApi(SITE_ORIGIN).get(clip.slug);
      },
    ],
    ["a read-only link's load", (api) => api.byLink.get({ kind: "read", token: readToken })],
    ["the entries sent into it", (api) => api.entries("my-clip")],
    [
      "a reveal",
      async (_api, clip) => {
        await one("update clips set burn_after_read = true where id = id returning 1 as done");
        return deviceApi(SITE_ORIGIN).reveal(clip, { expectKeyId: null }, { idempotencyKey: KEY });
      },
    ],
    [
      "a save of text behind the clip, which catches up",
      async (api, clip) => {
        await one("update clips set version = 9, crdt_snapshot = 'AQID' returning 1 as done");
        return api.saveText("my-clip", {
          ...textOver(clip, "mine"),
          state: "AQID",
          expectKeyId: null,
        });
      },
    ],
    [
      "an update appended, which brings back what others saved",
      async (api, clip) => {
        const append = { ...textOver(clip, undefined), update: "dQ==", expectKeyId: null };
        await api.append("my-clip", append);
        return api.append("my-clip", append);
      },
    ],
    [
      "a create sent again",
      (api) => api.save("my-clip", { content: "hello", createOnly: true }, { idempotencyKey: KEY }),
    ],
  ])("refuses once the site's day is spent: %s", async (_case, read) => {
    const api = device();
    const body = { content: "hello", createOnly: true } as const;
    const { clip } = await api.save("my-clip", body, { idempotencyKey: KEY });
    await sendUntilAnswered((idempotencyKey) =>
      api.addLink(clip, linkOf("read", readToken), { idempotencyKey }),
    );
    await sendUntilAnswered((idempotencyKey) =>
      api.addLink(clip, linkOf("write", writeToken), { idempotencyKey }),
    );
    await sendUntilAnswered((idempotencyKey) =>
      api.byLink.sendEntry(
        { kind: "write", token: writeToken },
        { entry: "sent", keyId: null },
        { idempotencyKey },
      ),
    );
    const found = await stored("my-clip");
    if (!found) throw new Error("The clip is gone");
    const { version } = found;
    const now = { slug: "my-clip", createdAt: clip.createdAt, version };
    // The site's day alone refuses a clip's text and nothing else on the way to it.
    holdReadsTo(1_000_000, 1);
    await expect(read(api, now)).rejects.toMatchObject(SITE_SPENT);
    expect(await stored("my-clip")).not.toBeNull();
  });

  it("lets a read-only link's holder follow the clip live once the site's day is spent", async () => {
    const api = device();
    const { clip } = await create(api);
    await sendUntilAnswered((idempotencyKey) =>
      api.addLink(clip, linkOf("read", readToken), { idempotencyKey }),
    );
    holdReadsTo(1_000_000, 1);
    const holder = { kind: "read", token: readToken } as const;
    await expect(api.byLink.realtimeGrant(holder)).resolves.toHaveProperty("token");
    await expect(api.byLink.get(holder)).rejects.toMatchObject(SITE_SPENT);
  });

  it("gives a burned clip to its reader again when the response was lost past the day", async () => {
    const { clip } = await create(deviceApi());
    await one("update clips set burn_after_read = true returning 1 as done");
    // Room for the two times a reveal reads the clip, as it checks it and as it burns it, and not
    // for a third.
    holdReadsTo(1_600, 1_600);
    failNext("POST", "/api/clip/reveal", "answerLost");
    const revealed = await sendUntilAnswered((idempotencyKey) =>
      device().reveal(clip, { expectKeyId: null }, { idempotencyKey }),
    );
    expect(revealed).toMatchObject({ burned: true, clip: { content: "hello" } });
    expect(await stored("my-clip")).toBeNull();
    expect(await sentToday()).toBeGreaterThan(1_600);
  });
});
