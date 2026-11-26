import { describe, expect, it, vi } from "vitest";
import { randomUuid } from "./random-uuid.ts";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomUuid", () => {
  it("makes a version 4 UUID", () => {
    expect(randomUuid()).toMatch(UUID_V4);
  });

  it("makes one where the context has no randomUUID, as over plain http", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const ids = new Set([randomUuid(), randomUuid()]);
    expect([...ids].every((id) => UUID_V4.test(id))).toBe(true);
    expect(ids.size).toBe(2);
  });
});
