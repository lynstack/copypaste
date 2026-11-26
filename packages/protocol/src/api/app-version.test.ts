import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { AppVersion } from "./app-version.ts";

describe("AppVersion", () => {
  it.each([{ version: "dpl_123" }, { version: null }])("reads %j", (answer) => {
    expect(v.parse(AppVersion, answer)).toEqual(answer);
  });

  it.each([{}, { version: 1 }])("refuses %j", (answer) => {
    expect(v.safeParse(AppVersion, answer).success).toBe(false);
  });
});
