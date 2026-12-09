import { NO_FILES } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { pastedAs } from "./paste";
import { textOverLimit } from "./site-text";

const MAX = TEST_SITE_LIMITS.maxTextBytes;
const clipboard = (text: string, files: File[] = []) => ({
  files: files as unknown as FileList,
  getData: (type: string) => (type === "text/plain" ? text : ""),
});
const empty = { text: "", selection: [0, 0] as const };

describe("pastedAs", () => {
  it("takes files as files to attach, naming a screenshot and keeping other names", () => {
    const shot = new File(["x"], "image.png", { type: "image/png" });
    const report = new File(["x"], "report.pdf", { type: "application/pdf" });
    const paste = pastedAs(clipboard("words", [shot, report]), empty, TEST_SITE_LIMITS);
    if (paste.as !== "files") throw new Error(`Taken as ${paste.as}`);
    expect(paste.files.map((f) => f.name)).toEqual([
      expect.stringMatching(/^screenshot-.*\.png$/),
      "report.pdf",
    ]);
  });

  it.each([
    ["text that fits", "a".repeat(MAX), empty, TEST_SITE_LIMITS, { as: "text" }],
    [
      "text over the limit",
      "a".repeat(MAX + 1),
      empty,
      TEST_SITE_LIMITS,
      { as: "file", pasted: "a".repeat(MAX + 1), maxTextBytes: MAX },
    ],
    [
      "text that fits only over the selection it replaces",
      "b".repeat(2),
      { text: "a".repeat(MAX), selection: [0, 2] as const },
      TEST_SITE_LIMITS,
      { as: "text" },
    ],
    [
      "text pasted into a text already full",
      "b",
      { text: "a".repeat(MAX), selection: [MAX, MAX] as const },
      TEST_SITE_LIMITS,
      { as: "file", pasted: "b", maxTextBytes: MAX },
    ],
    [
      "text over the limit, before the limits came",
      "a".repeat(MAX + 1),
      empty,
      null,
      { as: "text" },
    ],
    [
      "text over the limit, on a site that takes no files",
      "a".repeat(MAX + 1),
      empty,
      { ...TEST_SITE_LIMITS, maxFiles: NO_FILES },
      { as: "text" },
    ],
    ["nothing", "", empty, TEST_SITE_LIMITS, { as: "text" }],
  ] as const)("takes %s as it says", (_case, text, into, limits, expected) => {
    expect(pastedAs(clipboard(text), into, limits)).toEqual(expected);
  });
});

describe("textOverLimit", () => {
  it.each([
    ["text that fits", "a".repeat(MAX), TEST_SITE_LIMITS, null],
    ["text over the limit", "a".repeat(MAX + 1), TEST_SITE_LIMITS, MAX],
    ["text over the limit, before the limits came", "a".repeat(MAX + 1), null, null],
  ] as const)("answers %s with the limit it is over", (_case, text, limits, expected) => {
    expect(textOverLimit(text, limits)).toBe(expected);
  });
});
