import { OWNER_TOKEN_HEADER } from "@copypaste/protocol/api";
import { describe, expect, it } from "vitest";
import { HttpError } from "./http.ts";
import { creatorToken, isOwner } from "./owner-token.ts";
import { clipRow } from "./test/clip-fixtures.ts";

const withToken = (token?: string) =>
  new Request("http://x", { headers: token ? { [OWNER_TOKEN_HEADER]: token } : {} });

describe("owner tokens", () => {
  it("recognizes the creator by token", () => {
    const { token, hash } = creatorToken(withToken());
    expect(isOwner(clipRow({ owner_token_hash: hash }), withToken(token))).toBe(true);
  });

  it("rejects a missing or wrong token", () => {
    const { hash } = creatorToken(withToken());
    expect(isOwner(clipRow({ owner_token_hash: hash }), withToken())).toBe(false);
    expect(
      isOwner(clipRow({ owner_token_hash: hash }), withToken(creatorToken(withToken()).token)),
    ).toBe(false);
  });

  it("never matches a stored hash not of a token's length, without failing", () => {
    const { token } = creatorToken(withToken());
    expect(isOwner(clipRow({ owner_token_hash: "abcd" }), withToken(token))).toBe(false);
  });

  it("refuses a token not of the form it makes", () => {
    expect(() => creatorToken(withToken("short"))).toThrow(
      new HttpError(400, "Invalid owner token"),
    );
  });

  it("stores only a hash of the token", () => {
    const { token, hash } = creatorToken(withToken());
    expect(hash).not.toContain(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
