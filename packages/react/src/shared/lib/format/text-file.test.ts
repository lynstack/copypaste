import { describe, expect, it, vi } from "vitest";
import { textFile } from "./text-file";

describe("textFile", () => {
  it("makes a dated file holding the text", async () => {
    vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07Z") });
    const file = textFile("héllo");
    expect(file.name).toBe("text-2026-03-04T05-06-07.txt");
    expect(file.type).toBe("text/plain");
    expect(await file.text()).toBe("héllo");
  });

  it("names and types the file by its content", () => {
    vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07Z") });
    const file = textFile('{"a": [1, 2]}');
    expect(file.name).toBe("text-2026-03-04T05-06-07.json");
    expect(file.type).toBe("application/json");
  });
});
