import { GENERATED_PASSPHRASE_CHARACTERS, isShortPassphrase } from "@copypaste/core/limits";
import { docOneLine } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { generatePassphrase, PASSPHRASE_ALPHABET } from "./generated-passphrase.ts";

/** Makes the next random bytes asked for `bytes`, in order. */
function stubRandomBytes(bytes: number[]) {
  vi.spyOn(crypto, "getRandomValues").mockImplementation((into) => {
    (into as Uint8Array).set(bytes);
    return into;
  });
}

describe("generatePassphrase", () => {
  it("spells each random byte's low 5 bits, in groups of four a dash parts", () => {
    stubRandomBytes(Array.from({ length: GENERATED_PASSPHRASE_CHARACTERS }, (_, at) => at));
    expect(generatePassphrase()).toBe("0123-4567-89ab-cdef-ghjk");
  });

  it("picks from the whole alphabet and nothing else, whatever a byte's high bits", () => {
    // 31 and 255 share their low bits, as 32 and 0 do: the last and the first character.
    stubRandomBytes([31, 255, 32, 0, ...Array.from({ length: 16 }, () => 64 + 17)]);
    expect(generatePassphrase()).toBe("zz00-hhhh-hhhh-hhhh-hhhh");
  });

  it("asks for one random byte per character", () => {
    const random = vi.spyOn(crypto, "getRandomValues");
    generatePassphrase();
    expect(random).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ length: GENERATED_PASSPHRASE_CHARACTERS }),
    );
  });

  it("differs each time, and is never one a screen calls short", () => {
    const made = generatePassphrase();
    expect(made).toMatch(/^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){4}$/);
    expect(made).not.toBe(generatePassphrase());
    expect(isShortPassphrase(made)).toBe(false);
  });

  it("has an alphabet of 32 distinct characters, so 5 bits pick each evenly", () => {
    expect(new Set(PASSPHRASE_ALPHABET).size).toBe(32);
    expect(PASSPHRASE_ALPHABET).toHaveLength(32);
  });

  it("is as strong as the docs say", () => {
    const bits = GENERATED_PASSPHRASE_CHARACTERS * Math.log2(PASSPHRASE_ALPHABET.length);
    expect(docOneLine("docs/architecture/encryption.md")).toContain(
      `${GENERATED_PASSPHRASE_CHARACTERS} random characters from an alphabet of ${PASSPHRASE_ALPHABET.length} (${bits} bits)`,
    );
  });
});
