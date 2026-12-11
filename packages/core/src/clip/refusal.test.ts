import { NAME_CASE } from "@copypaste/vitest-config";
import { expect, it } from "vitest";
import {
  CONFLICTS_NOT_MOVED_ON,
  OUT_OF_ROOM,
  isRefusalCode,
  LIMIT_REFUSALS,
  MOVED_ON,
  REFUSAL_CODES,
  REFUSALS,
} from "./refusal.ts";

it("spells every refusal code in camelCase, like the API's JSON fields", () => {
  for (const code of REFUSAL_CODES) expect(code).toMatch(NAME_CASE.camel);
});

it("knows each refusal code by its exact spelling, and nothing else", () => {
  expect(REFUSAL_CODES.every(isRefusalCode)).toBe(true);
  for (const other of ["NotFound", "notfound", "toString", "", 404, null, undefined]) {
    expect(isRefusalCode(other)).toBe(false);
  }
});

it("counts as over a limit the refusals of each limit a site sets, and no other", () => {
  expect([...LIMIT_REFUSALS].sort()).toEqual(
    ["fileTooLarge", "filesFull", "filesOff", "lifetimeNotOffered", "linksFull", "tooLarge"].sort(),
  );
  expect(LIMIT_REFUSALS.has("notFound")).toBe(false);
});

it("names every conflict either moved on (load again) or not, never both", () => {
  const conflicts = REFUSAL_CODES.filter((code) => REFUSALS[code].status === 409);
  const sorted = [...MOVED_ON, ...CONFLICTS_NOT_MOVED_ON].sort();
  expect(sorted).toEqual([...conflicts].sort());
});

it("counts as moved on what a load shows anew, and no clip gone", () => {
  expect([...MOVED_ON].sort()).toEqual(
    [
      "encryption",
      "entriesChanged",
      "entriesPending",
      "fileEncryptionChanged",
      "filesBlockEncryption",
      "filesChanged",
      "filesFull",
      "linksChanged",
      "nameTaken",
      "neverExpires",
      "replaced",
      "settingChanged",
      "slotsChanged",
      "stale",
    ].sort(),
  );
  expect(MOVED_ON.has("notFound")).toBe(false);
});

it("counts as out of room the two refusals a later day or a smaller site mends, final for now", () => {
  expect([...OUT_OF_ROOM]).toEqual([
    "siteFull",
    "addressBudgetSpent",
    "addressReadsSpent",
    "siteReadsSpent",
  ]);
  // A 409 a load mends nothing of: a client neither retries it nor loads the clip for it.
  for (const code of OUT_OF_ROOM) {
    expect(REFUSALS[code].status).toBe(409);
    expect(CONFLICTS_NOT_MOVED_ON.has(code)).toBe(true);
  }
});
