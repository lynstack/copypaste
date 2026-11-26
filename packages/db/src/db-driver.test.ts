import { describe, expect, expectTypeOf, it } from "vitest";
import { DbError, type DbFunction } from "./db-driver.ts";

describe("DbError", () => {
  it("is an Error named for its kind, as the logs' exception.type reads it", () => {
    const error = new DbError({ code: "PT409", message: "refused" });
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "DbError", code: "PT409", message: "refused" });
  });

  it.each([
    ["filesBlockEncryption", "filesBlockEncryption"],
    ["", null],
    [undefined, null],
    [null, null],
    [5, null],
  ])("keeps the hint %j as %j", (hint, kept) => {
    expect(new DbError({ code: "PT409", message: "refused", hint }).hint).toBe(kept);
  });
});

describe("DbFunction", () => {
  it("names the functions the server calls, never one of the schema's own helpers", () => {
    expectTypeOf<"find_and_renew_clip">().toExtend<DbFunction>();
    expectTypeOf<"lock_live_clip">().not.toExtend<DbFunction>();
    expectTypeOf<"delete_clip">().not.toExtend<DbFunction>();
  });
});
