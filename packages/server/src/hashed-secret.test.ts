import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashSecret, matchesSecretHash } from "./hashed-secret.ts";

describe("hashSecret", () => {
  it("is the secret's SHA-256 in hex, which holds none of the secret", () => {
    const hash = hashSecret("s3cret-token");
    expect(hash).toBe(createHash("sha256").update("s3cret-token").digest("hex"));
    expect(hash).not.toContain("s3cret");
  });
});

describe("matchesSecretHash", () => {
  it("matches the secret the hash was made from, and no other", () => {
    const stored = hashSecret("s3cret-token");
    expect(matchesSecretHash("s3cret-token", stored)).toBe(true);
    expect(matchesSecretHash("s3cret-tokeN", stored)).toBe(false);
    expect(matchesSecretHash("", stored)).toBe(false);
  });

  it("never matches a stored hash of another length, without failing", () => {
    expect(matchesSecretHash("s3cret-token", "abcd")).toBe(false);
    expect(matchesSecretHash("s3cret-token", "")).toBe(false);
  });
});
