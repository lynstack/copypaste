import { describe, expect, it } from "vitest";
import { isOwnerToken, randomOwnerToken } from "./owner-token.ts";

describe("owner tokens", () => {
  it("are random, and of the form the server accepts", () => {
    const a = randomOwnerToken();
    expect(isOwnerToken(a)).toBe(true);
    expect(randomOwnerToken()).not.toBe(a);
  });

  it("are refused when shorter, longer or not base64url, since the server can't vouch for them", () => {
    const token = randomOwnerToken();
    expect(isOwnerToken(token.slice(1))).toBe(false);
    expect(isOwnerToken(`${token}A`)).toBe(false);
    expect(isOwnerToken(`${token.slice(1)}+`)).toBe(false);
    expect(isOwnerToken("")).toBe(false);
  });
});
