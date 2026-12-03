import { describe, expect, it } from "vitest";
import type { ContentKey } from "./clips.ts";
import { clipJson } from "./reveal.ts";

describe("clipJson", () => {
  const target = { slug: null, url: "https://copy.example/clip#.r1secret.e1" };
  const shown = { text: "read", files: [], saved: [] };
  // What the site calls the clip, which the JSON doesn't repeat.
  const clip = { burnAfterRead: false, expiresAt: null, encrypted: false };
  const key: ContentKey = { key: {} as CryptoKey, keyId: "key-1", opener: { kind: "link" } };

  it.each([
    ["a key", key, true],
    ["no key", null, false],
  ])("says a clip whose text was opened under %s is encrypted: %s", (_name, under, encrypted) => {
    expect(clipJson(target, { clip, key: under, burned: false }, shown).encrypted).toBe(encrypted);
  });
});
