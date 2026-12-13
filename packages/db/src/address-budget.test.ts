import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import type { ReadBudget, WholeSaveBudget } from "./address-budget.ts";
import { appendClipUpdateAsAuthorized } from "./clip-appends.ts";
import { findClipEntries, sendClipEntryAsAuthorized } from "./clip-entries.ts";
import { registerClipFileAsAuthorized } from "./clip-files.ts";
import { rekeyClipAsAuthorized } from "./clip-key-writes.ts";
import { findAndRenewClipByLink } from "./clip-links.ts";
import {
  findAndRenewClip,
  findAndRenewWholeClip,
  findClipCatchUp,
  findClipWithoutText,
} from "./clip-reads.ts";
import { findAndCountAppliedRequest } from "./clip-requests.ts";
import { burnOnReveal, createClip, updateClipWithinBudget } from "./clip-writes.ts";
import { ReadRefused } from "./refusable.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

const clip = { id: "c1", burn_after_read: false, key_id: null, version: 4 };
const text = { content: "", crdt_state: null, crdt_snapshot: null, last_save_id: "s1" };
/** The `Idempotency-Key` each keyed write is sent under. */
const KEY = "66666666-6666-4666-8666-666666666666";

const BUDGET = { address: "203.0.113.7", dailyBytes: 500, dailyRewriteBytes: 900 };

/** Every write that spends from an address's budget, called with `budget`. */
const SPENDING: Record<string, (budget: WholeSaveBudget) => Promise<unknown>> = {
  create_clip: (budget) =>
    createClip(
      fakeDb,
      {
        slug: "my-clip",
        ...text,
        last_save_id: null,
        encrypted: false,
        key_id: null,
        write_proof_hash: null,
        key_slots: null,
        entry_key: null,
        burn_after_read: false,
        owner_token_hash: "h",
        expires_at: null,
        kept_days: 3,
      },
      null,
      { maxDatabaseBytes: 9_000, budget },
    ),
  update_clip_at_version: (budget) => updateClipWithinBudget(fakeDb, clip, {}, null, budget),
  append_clip_update_as_authorized: (budget) =>
    appendClipUpdateAsAuthorized(
      fakeDb,
      clip,
      {
        keyId: null,
        after: 4,
        update: "dQ==",
        maxUpdates: 100,
        maxBytes: 1_000,
        saveId: null,
        beside: null,
        entries: null,
      },
      budget,
      null,
    ),
  send_clip_entry_as_authorized: (budget) =>
    sendClipEntryAsAuthorized(
      fakeDb,
      clip,
      { linkId: "l1", keyId: null, entry: "ZQ==", maxEntries: 10, maxBytes: 1_000 },
      KEY,
      budget,
    ),
  rekey_clip_as_authorized: (budget) =>
    rekeyClipAsAuthorized(fakeDb, clip, { keyId: null, slotIds: [] }, text, null, [], KEY, budget),
  register_clip_file_as_authorized: (budget) =>
    registerClipFileAsAuthorized(
      fakeDb,
      clip,
      {
        fileId: "f1",
        storagePath: "c1/f1",
        name: "a.txt",
        mime: "text/plain",
        size: 10,
        maxFiles: 10,
        maxStoredBytes: 1_000,
        linkWindowSeconds: 900,
        confirmBy: new Date("2026-01-01T00:30:00.000Z"),
        keyId: null,
        wrappedKey: null,
        idempotencyKey: KEY,
      },
      budget && {
        address: budget.address,
        dailyFileBytes: budget.dailyBytes,
        dailyClipBytes: budget.dailyBytes === null ? null : 50,
      },
    ),
};

describe("registerClipFileAsAuthorized", () => {
  it("names what the address may store in rows beside its day of uploads", async () => {
    fake.answer = { data: "ok", error: null };
    await defined(SPENDING.register_clip_file_as_authorized)(BUDGET);
    expect(defined(fake.rpcCalls[0])[1]).toMatchObject({
      p_address_bytes: 500,
      p_address_row_bytes: 50,
    });
  });

  it("names the day of uploads without the rows', when only it is set", async () => {
    fake.answer = { data: "ok", error: null };
    await registerClipFileAsAuthorized(
      fakeDb,
      clip,
      {
        fileId: "f1",
        storagePath: "c1/f1",
        name: "a.txt",
        mime: "text/plain",
        size: 10,
        maxFiles: 10,
        maxStoredBytes: null,
        linkWindowSeconds: 900,
        confirmBy: new Date("2026-01-01T00:30:00.000Z"),
        keyId: null,
        wrappedKey: null,
        idempotencyKey: KEY,
      },
      { address: "203.0.113.7", dailyFileBytes: 500, dailyClipBytes: null },
    );
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).toMatchObject({ p_address: "203.0.113.7", p_address_bytes: 500 });
    expect(args).not.toHaveProperty("p_address_row_bytes");
  });

  it("names no row budget for a host that reads no address", async () => {
    fake.answer = { data: "ok", error: null };
    await defined(SPENDING.register_clip_file_as_authorized)(null);
    expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_address_row_bytes");
  });
});

describe("a save of the whole text", () => {
  it.each([
    ["update_clip_at_version", true],
    ["rekey_clip_as_authorized", true],
    ["create_clip", false],
    ["append_clip_update_as_authorized", false],
    ["send_clip_entry_as_authorized", false],
    ["register_clip_file_as_authorized", false],
  ])("alone names what the address may write over: %s, %s", async (fn, names) => {
    fake.answer = { data: "ok", error: null };
    await defined(SPENDING[fn])(BUDGET);
    const args = defined(fake.rpcCalls[0])[1];
    if (names) expect(args).toMatchObject({ p_address_rewrite_bytes: 900 });
    else expect(args).not.toHaveProperty("p_address_rewrite_bytes");
  });
});

describe.each(Object.entries(SPENDING))("%s", (fn, call) => {
  it("names the address and what it may store in a day", async () => {
    fake.answer = { data: "ok", error: null };
    await call(BUDGET);
    expect(defined(fake.rpcCalls[0])).toEqual([
      fn,
      expect.objectContaining({ p_address: "203.0.113.7", p_address_bytes: 500 }),
    ]);
  });

  it("names neither for a host that reads no address", async () => {
    fake.answer = { data: "ok", error: null };
    await call(null);
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).not.toHaveProperty("p_address");
    expect(args).not.toHaveProperty("p_address_bytes");
    expect(args).not.toHaveProperty("p_address_rewrite_bytes");
  });

  it("names the address but no amount the host left unset, which the function takes for none", async () => {
    fake.answer = { data: "ok", error: null };
    await call({ address: "203.0.113.7", dailyBytes: null, dailyRewriteBytes: null });
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).toMatchObject({ p_address: "203.0.113.7" });
    expect(args).not.toHaveProperty("p_address_bytes");
    expect(args).not.toHaveProperty("p_address_rewrite_bytes");
  });

  it("answers the database's refusal with its code", async () => {
    fake.answer = conflict("PT409", "This address has stored enough", "addressBudgetSpent");
    expect(await call(BUDGET)).toEqual({
      status: "refused",
      reason: "This address has stored enough",
      code: "addressBudgetSpent",
    });
  });
});

/** Every read that sends a clip's text, called with `reads`, by the function it calls. */
const READING: [string, (reads: ReadBudget) => Promise<unknown>][] = [
  ["find_and_renew_clip", (reads) => findAndRenewClip(fakeDb, "s", { proofHashes: [] }, reads)],
  [
    "find_and_renew_clip",
    (reads) => findAndRenewWholeClip(fakeDb, "s", { proofHashes: [] }, reads),
  ],
  ["find_and_renew_clip_by_link", (reads) => findAndRenewClipByLink(fakeDb, "h", [], true, reads)],
  ["find_clip_without_text", (reads) => findClipWithoutText(fakeDb, "s", reads)],
  ["find_clip_catch_up", (reads) => findClipCatchUp(fakeDb, "c1", reads)],
  ["find_clip_entries", (reads) => findClipEntries(fakeDb, "c1", reads)],
  ["find_and_count_applied_request", (reads) => findAndCountAppliedRequest(fakeDb, "k", reads)],
];
/** The writes that send a clip's text back, likewise: each answers a refusal as its result. */
const WRITING: [string, (reads: ReadBudget) => Promise<unknown>][] = [
  [
    "burn_on_reveal",
    (reads) => burnOnReveal(fakeDb, "c1", null, new Date("2026-01-01T00:00:00Z"), KEY, reads),
  ],
  [
    "append_clip_update_as_authorized",
    (reads) =>
      appendClipUpdateAsAuthorized(
        fakeDb,
        clip,
        {
          keyId: null,
          after: 4,
          update: "dQ==",
          maxUpdates: 100,
          maxBytes: 1_000,
          saveId: null,
          beside: null,
          entries: null,
        },
        null,
        reads,
      ),
  ],
];
const READS = { address: "203.0.113.7", dailyBytes: 500, siteDailyBytes: 900 };

describe("a clip's text sent", () => {
  it.each([...READING, ...WRITING])(
    "by %s names its address's day and the site's",
    async (fn, call) => {
      await call(READS);
      expect(defined(fake.rpcCalls[0])).toEqual([
        fn,
        expect.objectContaining({
          p_reads: { address: "203.0.113.7", address_bytes: 500, site_bytes: 900 },
        }),
      ]);
    },
  );

  it.each([...READING, ...WRITING])(
    "by %s names none on a host that reads no address",
    async (_fn, call) => {
      await call(null);
      expect(defined(fake.rpcCalls[0])[1]).not.toHaveProperty("p_reads");
    },
  );

  const spent = () => {
    fake.answer = conflict("PT409", "The site sent enough", "siteReadsSpent");
    return { status: "refused", reason: "The site sent enough", code: "siteReadsSpent" };
  };

  it.each(READING)("by %s throws the refusal past a day", async (_fn, call) => {
    const refusal = spent();
    const err: unknown = await call(READS).catch((thrown: unknown) => thrown);
    expect(err).toBeInstanceOf(ReadRefused);
    expect(err).toMatchObject({ name: "ReadRefused", message: refusal.reason, refusal });
  });

  it.each(WRITING)("by %s answers the refusal past a day", async (_fn, call) => {
    const refusal = spent();
    expect(await call(READS)).toEqual(refusal);
  });
});
