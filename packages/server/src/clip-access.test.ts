import type { RefusableAction } from "@copypaste/core/access";
import { describe, expect, it } from "vitest";
import { assertCan, canReadText } from "./clip-access.ts";
import { HttpError } from "./http.ts";

const normal = { burn_after_read: false };
const burn = { burn_after_read: true };

const REFUSABLE: RefusableAction[] = [
  "edit",
  "extend",
  "delete",
  "attachFiles",
  "readFiles",
  "liveSync",
  "changeBurn",
  "changeEncryption",
  "changeLifetime",
];

describe("clip access", () => {
  it.each(REFUSABLE)("names a denied %s with its own code", (action) => {
    let thrown: unknown;
    try {
      assertCan(action, burn, false);
    } catch (err) {
      thrown = err;
    }
    const code = `denied${action[0]?.toUpperCase()}${action.slice(1)}`;
    expect(thrown).toMatchObject({ status: 403, code });
  });

  it("allows what the rule allows, on the clip as stored", () => {
    expect(() => assertCan("edit", normal, false)).not.toThrow();
    expect(() => assertCan("changeBurn", burn, true)).not.toThrow();
    expect(() => assertCan("liveSync", null, false)).not.toThrow();
    expect(() => assertCan("edit", null, false)).toThrow(HttpError);
  });

  it("throws a 403 with a reason when denied", () => {
    expect(() => assertCan("changeEncryption", normal, false)).toThrow(HttpError);
    let thrown: unknown;
    try {
      assertCan("delete", burn, false);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HttpError);
    expect(thrown).toMatchObject({ status: 403, message: expect.stringMatching(/creator/) });
  });

  it("lets only the creator read a burn-after-read clip's text unrevealed", () => {
    expect(canReadText(normal, false)).toBe(true);
    expect(canReadText(burn, false)).toBe(false);
    expect(canReadText(burn, true)).toBe(true);
  });
});
