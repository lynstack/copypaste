import { NAME_CASE } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { SITE_PASS_HEADER, SiteUnlockRequest, SiteUnlockResponse } from "./site-unlock.ts";

describe("SiteUnlockRequest", () => {
  it("takes a password", () => {
    expect(v.parse(SiteUnlockRequest, { password: "open sesame" })).toEqual({
      password: "open sesame",
    });
  });

  it.each([{}, { password: "" }, { password: 1 }])("refuses %j", (body) => {
    expect(v.safeParse(SiteUnlockRequest, body).success).toBe(false);
  });
});

describe("SiteUnlockResponse", () => {
  it.each([{ locked: false }, { locked: true, pass: "1800000000000.c2ln" }])("reads %j", (body) => {
    expect(v.parse(SiteUnlockResponse, body)).toEqual(body);
  });

  it.each([{ locked: true }, { locked: true, pass: "" }, {}])("refuses %j", (body) => {
    expect(v.safeParse(SiteUnlockResponse, body).success).toBe(false);
  });
});

it("spells the pass's header as our own headers are", () => {
  expect(SITE_PASS_HEADER).toMatch(NAME_CASE.header);
});
