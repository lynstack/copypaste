import { describe, expect, it } from "vitest";
import { fromBase64, fromBase64url, toBase64, toBase64url } from "./base64.ts";

const bytes = (...values: number[]) => new Uint8Array(values);

describe("base64", () => {
  it.each([
    [bytes(), ""],
    [bytes(0x66), "Zg=="],
    [bytes(0x66, 0x6f), "Zm8="],
    [bytes(0x66, 0x6f, 0x6f), "Zm9v"],
  ])("encodes %j as %j (RFC 4648 test vectors)", (input, encoded) => {
    expect(toBase64(input)).toBe(encoded);
    expect(fromBase64(encoded)).toEqual(input);
  });

  it("round-trips data larger than one chunk", () => {
    const large = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(large))).toEqual(large);
  });

  it("rejects text outside the alphabet", () => {
    expect(() => fromBase64("not base64!")).toThrow(
      expect.objectContaining({ name: "InvalidCharacterError" }),
    );
  });
});

describe("base64url", () => {
  it("uses - and _ and drops the padding", () => {
    expect(toBase64url(bytes(0xfb, 0xff))).toBe("-_8");
    expect(fromBase64url("-_8")).toEqual(bytes(0xfb, 0xff));
  });

  it("reads what Node's base64url writes", () => {
    const random = crypto.getRandomValues(new Uint8Array(64));
    expect(toBase64url(random)).toBe(Buffer.from(random).toString("base64url"));
    expect(fromBase64url(Buffer.from(random).toString("base64url"))).toEqual(random);
  });
});
