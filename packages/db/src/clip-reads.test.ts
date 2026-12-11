import { beforeEach, describe, expect, it } from "vitest";
import {
  findAndRenewClip,
  findAndRenewWholeClip,
  findClipCatchUp,
  findClipWithoutText,
} from "./clip-reads.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

describe("findAndRenewClip", () => {
  it("names the clip it holds and the proofs sent to the database, which answers only its row while it is so", async () => {
    fake.answer = { data: { held: true, clip: { id: "c1" } }, error: null };
    const held = { createdAt: "2026-01-01T00:00:00Z", version: 3 };
    const proofHashes = ["a".repeat(64), "b".repeat(64)];
    expect(await findAndRenewClip(fakeDb, "my-clip", { proofHashes }, null, held)).toEqual({
      held: true,
      clip: { id: "c1" },
    });
    expect(fake.rpcCalls.at(-1)).toEqual([
      "find_and_renew_clip",
      {
        p_slug: "my-clip",
        p_write_proof_hashes: proofHashes,
        p_created_at: held.createdAt,
        p_version: 3,
      },
    ]);
  });

  it("finds nothing under a free name", async () => {
    expect(await findAndRenewClip(fakeDb, "my-clip", { proofHashes: [] }, null)).toBeNull();
    expect(await findAndRenewWholeClip(fakeDb, "my-clip", { proofHashes: [] }, null)).toBeNull();
  });

  it("loads the clip whole when it names none held", async () => {
    fake.answer = { data: { held: false, clip: { id: "c1", clip_files: [] } }, error: null };
    expect(await findAndRenewWholeClip(fakeDb, "my-clip", { proofHashes: [] }, null)).toEqual({
      id: "c1",
      clip_files: [],
    });
    expect(fake.rpcCalls.at(-1)).toEqual([
      "find_and_renew_clip",
      { p_slug: "my-clip", p_write_proof_hashes: [] },
    ]);
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      findAndRenewClip(fakeDb, "my-clip", { proofHashes: [] }, null),
    ).rejects.toMatchObject({
      message: "boom",
    });
  });

  it("refuses to pass on a row held by version when it named none, as if it were whole", async () => {
    fake.answer = { data: { held: true, clip: { id: "c1" } }, error: null };
    await expect(
      findAndRenewWholeClip(fakeDb, "my-clip", { proofHashes: [] }, null),
    ).rejects.toMatchObject({
      message: "find_and_renew_clip held a clip no version was named for",
    });
  });
});

describe("findClipWithoutText", () => {
  it("asks the database for the clip without its text", async () => {
    fake.answer = { data: { id: "c1", has_crdt_state: true, clip_files: [] }, error: null };
    expect(await findClipWithoutText(fakeDb, "my-clip", null)).toEqual({
      id: "c1",
      has_crdt_state: true,
      clip_files: [],
    });
    expect(fake.rpcCalls.at(-1)).toEqual(["find_clip_without_text", { p_slug: "my-clip" }]);
  });

  it("finds nothing under a free name, and throws the database's error", async () => {
    expect(await findClipWithoutText(fakeDb, "my-clip", null)).toBeNull();
    fake.answer = conflict("XX000", "boom");
    await expect(findClipWithoutText(fakeDb, "my-clip", null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("findClipCatchUp", () => {
  it("asks the database for what a device behind the clip lacks", async () => {
    fake.answer = { data: { id: "c1", crdt_snapshot: "s", clip_updates: [] }, error: null };
    expect(await findClipCatchUp(fakeDb, "c1", null)).toEqual({
      id: "c1",
      crdt_snapshot: "s",
      clip_updates: [],
    });
    expect(fake.rpcCalls.at(-1)).toEqual(["find_clip_catch_up", { p_clip_id: "c1" }]);
  });

  it("finds nothing once the clip is gone, and throws the database's error", async () => {
    expect(await findClipCatchUp(fakeDb, "c1", null)).toBeNull();
    fake.answer = conflict("XX000", "boom");
    await expect(findClipCatchUp(fakeDb, "c1", null)).rejects.toMatchObject({ message: "boom" });
  });
});
