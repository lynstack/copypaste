import { sendUntilAnswered } from "@copypaste/client/outbox";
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

/** A save of `content` over the clip as `clip` names it, which must still exist. */
const textOver = (clip: { version: number; createdAt: string }, content: string | undefined) => ({
  ...(content === undefined ? {} : { content }),
  baseVersion: clip.version,
  baseCreatedAt: clip.createdAt,
  mustExist: true as const,
});

/**
 * Holds each address to `clips` bytes added to clips, `files` bytes of uploads and `rewrites`
 * bytes of whole saves a day.
 */
const holdAddressesTo = (clips: number, files = 1_000_000, rewrites = 1_000_000) => {
  site.addressBudgets = {
    dailyClipBytes: clips,
    dailyFileBytes: files,
    dailyRewriteBytes: rewrites,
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
