import { NO_FILES } from "@copypaste/core/limits";
import { describe, expect, it } from "vitest";
import { formatSize, say } from "#/shared/i18n";
import { admitFiles as admit } from "./attachments";

/** The site's limits in these tests: a clip holds 5 files, of 1000 bytes each at most. */
const LIMITS = { maxFileBytes: 1000, maxFiles: 5 };
const MAX_FILE_BYTES = LIMITS.maxFileBytes;
const MAX_FILES_PER_CLIP = LIMITS.maxFiles;

/** The problem in English, as the tests compare it, for a clip with room for `room` more. */
function admitFiles(files: { name: string; size: number }[], room: number) {
  const { admitted, problem } = admit(files, MAX_FILES_PER_CLIP - room, LIMITS);
  return { admitted, problem: problem && say(problem, "en") };
}

const file = (name: string, size = 1) => ({ name, size });
const sizeProblem = (names: string) =>
  `Skipped ${names}: files can be up to ${formatSize(MAX_FILE_BYTES, "en")}.`;
const countProblem = (skipped: string) =>
  `A clip holds up to ${MAX_FILES_PER_CLIP} files, so ${skipped} skipped.`;

describe("admitFiles", () => {
  it("admits none on a site that takes no files, saying so alone", () => {
    const offered = [file("ok"), file("blank", 0), file("huge", MAX_FILE_BYTES + 1)];
    const { admitted, problem } = admit(offered, 0, { ...LIMITS, maxFiles: NO_FILES });
    expect(admitted).toEqual([]);
    expect(problem && say(problem, "en")).toBe("This site doesn't take files.");
    expect(admit([], 0, { ...LIMITS, maxFiles: NO_FILES })).toEqual({
      admitted: [],
      problem: null,
    });
  });

  it("admits everything that fits, with no message", () => {
    const files = [file("a"), file("b")];
    expect(admitFiles(files, 5)).toEqual({ admitted: files, problem: null });
  });

  it("admits a file of exactly the size limit", () => {
    const exact = file("exact", MAX_FILE_BYTES);
    expect(admitFiles([exact], 1)).toEqual({ admitted: [exact], problem: null });
  });

  it("names files over the size limit", () => {
    const { admitted, problem } = admitFiles([file("ok"), file("huge", MAX_FILE_BYTES + 1)], 5);
    expect(admitted.map((f) => f.name)).toEqual(["ok"]);
    expect(problem).toBe(sizeProblem("huge"));
  });

  it("says why files too large aren't sent another way, after naming them, and only then", () => {
    const why = () => "Nor can they go directly.";
    const huge = file("huge", MAX_FILE_BYTES + 1);
    const { problem } = admit([huge, file("blank", 0)], 0, LIMITS, why);
    expect(problem && say(problem, "en")).toBe(
      `Skipped blank: empty files can't be attached. ${sizeProblem("huge")} ${why()}`,
    );
    expect(admit([file("ok")], 0, LIMITS, why).problem).toBeNull();
  });

  it("names empty files, which can't be attached", () => {
    const { admitted, problem } = admitFiles([file("ok"), file("blank", 0)], 5);
    expect(admitted.map((f) => f.name)).toEqual(["ok"]);
    expect(problem).toBe("Skipped blank: empty files can't be attached.");
  });

  it("says how many files the count limit dropped", () => {
    const { admitted, problem } = admitFiles([file("a"), file("b"), file("c")], 1);
    expect(admitted.map((f) => f.name)).toEqual(["a"]);
    expect(problem).toBe(countProblem("2 files were"));
  });

  it("skips only empty files while the tab knows no limits", () => {
    const files = [file("a"), file("huge", 10 * MAX_FILE_BYTES), file("blank", 0)];
    const { admitted, problem } = admit(files, 100, null);
    expect(admitted.map((f) => f.name)).toEqual(["a", "huge"]);
    expect(problem && say(problem, "en")).toBe("Skipped blank: empty files can't be attached.");
  });

  it("reports both problems at once and treats negative room as none", () => {
    const { admitted, problem } = admitFiles([file("a"), file("huge", MAX_FILE_BYTES + 1)], -2);
    expect(admitted).toEqual([]);
    expect(problem).toBe(`${sizeProblem("huge")} ${countProblem("1 file was")}`);
  });
});

describe("admitFiles in Vietnamese", () => {
  it("lists the skipped files in the page's language", () => {
    const { problem } = admit(
      [
        { name: "a", size: 0 },
        { name: "b", size: 0 },
      ],
      0,
      LIMITS,
    );
    expect(problem && say(problem, "vi")).toBe("Đã bỏ qua a và b: không thể đính kèm tệp rỗng.");
  });
});
