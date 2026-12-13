import { ReadRefused } from "@copypaste/db/driver";
import type * as DbModule from "@copypaste/db/queries";
import { IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError, json } from "./http.ts";
import { once, onceWhenKeyed } from "./idempotency.ts";
import { clipRow } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));

const deps = testDeps();
const KEY = "66666666-6666-4666-8666-666666666666";
const req = () => new Request("http://x/api", { headers: { [IDEMPOTENCY_KEY_HEADER]: KEY } });
const landed = { clipId: clipRow().id, kind: "save", version: 2, answer: null } as const;
const READS_SPENT = { status: "refused", reason: "Spent", code: "addressReadsSpent" } as const;
const replayed = () => json({ replayed: true });

beforeEach(resetWorld);

describe("once", () => {
  it("refuses a write naming no key with 400, looking up no record and carrying out nothing", async () => {
    world.appliedLookups = [landed];
    const carriedOut = vi.fn(async () => json({ carriedOut: true }));
    const res = once(deps, new Request("http://x/api"), ["delete"], carriedOut, async () =>
      replayed(),
    );
    await expect(res).rejects.toMatchObject({
      status: 400,
      message: `Send an ${IDEMPOTENCY_KEY_HEADER} header`,
    });
    expect(carriedOut).not.toHaveBeenCalled();
    expect(world.appliedLookups).toEqual([landed]);
  });

  it("replays a record of one of its kinds, and carries out a key another write's record is under", async () => {
    world.applied.set(KEY, landed);
    const carryOut = async () => json({ carriedOut: true });
    const own = await once(deps, req(), ["create", "save"], carryOut, async () => replayed());
    expect(await own.json()).toEqual({ replayed: true });
    const other = await once(deps, req(), ["delete"], carryOut, async () => replayed());
    expect(await other.json()).toEqual({ carriedOut: true });
  });
});

describe("onceWhenKeyed", () => {
  it("carries out a save naming no key, looking up no record", async () => {
    world.appliedLookups = [landed];
    const carriedOut = vi.fn(async (key: string | null) => json({ key }));
    const res = await onceWhenKeyed(
      deps,
      new Request("http://x/api"),
      ["save"],
      carriedOut,
      async () => replayed(),
    );
    expect(await res.json()).toEqual({ key: null });
    expect(world.appliedLookups).toEqual([landed]);
  });

  it("replays a save naming a key its record is under", async () => {
    world.applied.set(KEY, landed);
    const carryOut = async () => json({ carriedOut: true });
    const res = await onceWhenKeyed(deps, req(), ["save"], carryOut, async () => replayed());
    expect(await res.json()).toEqual({ replayed: true });
  });
});

describe("once, when carrying the write out fails", () => {
  it.each([
    ["a refusal", new HttpError(409, "Changed", "stale"), "replays"],
    ["a read refused for its day", new ReadRefused(READS_SPENT), "replays"],
    ["an error of the server's", new HttpError(500, "Broken"), "throws"],
    ["a refusal to retry", new HttpError(503, "Busy", "busy"), "throws"],
    ["an error no route made", new Error("database down"), "throws"],
  ])("checked against a record landed meanwhile, %s %s", async (_case, error, outcome) => {
    // Not carried out when first looked up; carried out by the time the failure is checked.
    world.appliedLookups = [null, landed];
    const answer = once(
      deps,
      req(),
      ["save"],
      async () => {
        throw error;
      },
      async () => replayed(),
    );
    if (outcome === "throws") {
      await expect(answer).rejects.toBe(error);
      // A failure of the server's is not checked against the record again.
      expect(world.appliedLookups).toEqual([landed]);
      return;
    }
    expect(await (await answer).json()).toEqual({ replayed: true });
    expect(world.appliedLookups).toEqual([]);
  });
});
