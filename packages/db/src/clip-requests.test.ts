import { beforeEach, describe, expect, it } from "vitest";
import { findAndCountAppliedRequest } from "./clip-requests.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

describe("findAndCountAppliedRequest", () => {
  const KEY = "66666666-6666-4666-8666-666666666666";

  it("reads the record the key names, while it lasts", async () => {
    fake.answer = {
      data: { clip_id: "c1", kind: "register_file", version: null, answer: { file_id: "f" } },
      error: null,
    };
    expect(await findAndCountAppliedRequest(fakeDb, KEY, null)).toEqual({
      clipId: "c1",
      kind: "register_file",
      version: null,
      answer: { file_id: "f" },
    });
    expect(fake.rpcCalls).toEqual([["find_and_count_applied_request", { p_key: KEY }]]);
  });

  it("finds none when no request named the key, or its record expired", async () => {
    expect(await findAndCountAppliedRequest(fakeDb, KEY, null)).toBeNull();
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(findAndCountAppliedRequest(fakeDb, KEY, null)).rejects.toMatchObject({
      code: "XX000",
      message: "boom",
    });
  });
});
