import { describe, expect, it } from "vitest";
import { deviceColor, deviceInitial } from "./device-avatar";

describe("deviceInitial", () => {
  it("takes the system's first letter, then the browser's, then a question mark", () => {
    expect(deviceInitial("Chrome · Android")).toBe("A");
    expect(deviceInitial("Firefox")).toBe("F");
    expect(deviceInitial("")).toBe("?");
  });
});

describe("deviceColor", () => {
  it("gives a device the same color every time, and spreads devices over the colors", () => {
    expect(deviceColor("device-a")).toBe(deviceColor("device-a"));
    const colors = new Set(Array.from({ length: 50 }, (_, i) => deviceColor(`key-${i}`)));
    expect(colors.size).toBe(5);
  });
});
