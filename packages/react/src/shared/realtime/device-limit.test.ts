import { describe, expect, it } from "vitest";
import { isPastDeviceLimit } from "./device-limit";

const devices = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `d${i}`, joinedAt: i }));

describe("isPastDeviceLimit", () => {
  it("lets in the first devices to join and no more", () => {
    const list = [...devices(10), { key: "late", joinedAt: 100 }];
    expect(isPastDeviceLimit(list, "d9", 10)).toBe(false);
    expect(isPastDeviceLimit(list, "late", 10)).toBe(true);
  });

  it("breaks a tie in join time the same way on every device", () => {
    const list = [...devices(9), { key: "b", joinedAt: 50 }, { key: "a", joinedAt: 50 }];
    expect(isPastDeviceLimit(list, "a", 10)).toBe(false);
    expect(isPastDeviceLimit(list, "b", 10)).toBe(true);
  });

  it("can't tell until this device's own presence is listed", () => {
    expect(isPastDeviceLimit(devices(12), "me", 10)).toBeNull();
  });
});
