import { describe, expect, it } from "vitest";
import { besideSaveIdFor } from "./save-flight";

describe("besideSaveIdFor", () => {
  const base = { version: 4, createdAt: "2026-01-01T00:00:00.000Z", generation: 2 };
  const flight = { ...base, text: "hello", id: "in-flight", keepsHistory: true };

  it("names the save in flight taken over the same version, clip and doc", () => {
    expect(besideSaveIdFor(flight, base)).toBe("in-flight");
  });

  it.each([
    ["none in flight", null, base],
    ["another version", flight, { ...base, version: 5 }],
    ["another clip", flight, { ...base, createdAt: "2026-02-01T00:00:00.000Z" }],
    ["another doc", flight, { ...base, generation: 3 }],
    ["one regrowing the text from its own seed", { ...flight, keepsHistory: false }, base],
  ])("names none beside %s", (_case, inFlight, sent) => {
    expect(besideSaveIdFor(inFlight, sent)).toBeUndefined();
  });
});
