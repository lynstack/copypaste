import { LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import { describe, expect, it } from "vitest";
import { fromBase64url } from "./base64.ts";
import { LINK_SECRET_BYTES, newLinkSecret } from "./link-key.ts";

const secret = newLinkSecret();

describe("newLinkSecret", () => {
  it("returns 16 random bytes as unpadded base64url", () => {
    expect(secret).toMatch(LINK_SECRET_PATTERN);
    expect(fromBase64url(secret)).toHaveLength(LINK_SECRET_BYTES);
    expect(secret).not.toBe(newLinkSecret());
  });
});
