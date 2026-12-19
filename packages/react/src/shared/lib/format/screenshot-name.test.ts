import { describe, expect, it, vi } from "vitest";
import { nameScreenshot } from "./screenshot-name";

describe("nameScreenshot", () => {
  it("renames the generic image.png that browsers give pasted screenshots", () => {
    vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07Z") });
    const renamed = nameScreenshot(new File(["x"], "image.png", { type: "image/png" }));
    expect(renamed.name).toBe("screenshot-2026-03-04T05-06-07.png");
    expect(renamed.type).toBe("image/png");
    vi.useRealTimers();
  });

  it("names a screenshot a PNG when its type names no format", () => {
    vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07Z") });
    const renamed = nameScreenshot(new File(["x"], "image.png", { type: "image" }));
    expect(renamed.name).toBe("screenshot-2026-03-04T05-06-07.png");
    vi.useRealTimers();
  });

  it("keeps real file names", () => {
    const file = new File(["x"], "report.pdf", { type: "application/pdf" });
    expect(nameScreenshot(file)).toBe(file);
  });
});
