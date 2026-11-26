import { describe, expect, it } from "vitest";
import { mergeText } from "./merge-text";

describe("mergeText", () => {
  it("takes the side that changed when only one did", () => {
    expect(mergeText("a b c", "a B c", "a b c")).toEqual({ text: "a B c", conflicts: [] });
    expect(mergeText("a b c", "a b c", "a b C")).toEqual({ text: "a b C", conflicts: [] });
  });

  it("keeps both sides' changes to different lines", () => {
    const base = "one\ntwo\nthree\nfour\n";
    const ours = "one!\ntwo\nthree\nfour\n";
    const theirs = "one\ntwo\nthree\nfour?\n";
    expect(mergeText(base, ours, theirs)).toEqual({
      text: "one!\ntwo\nthree\nfour?\n",
      conflicts: [],
    });
  });

  it("keeps both sides' lines added at different places, and lines deleted", () => {
    const base = "a\nb\nc\nd\ne\n";
    const ours = "start\na\nb\nd\ne\n";
    const theirs = "a\nb\nc\nd\ne\nend\n";
    expect(mergeText(base, ours, theirs)).toEqual({
      text: "start\na\nb\nd\ne\nend\n",
      conflicts: [],
    });
  });

  it("keeps both sides' changes to different words of one line", () => {
    const base = "Meet on Monday at noon in the hall.";
    const ours = "Meet on Tuesday at noon in the hall.";
    const theirs = "Meet on Monday at noon in the garden.";
    expect(mergeText(base, ours, theirs)).toEqual({
      text: "Meet on Tuesday at noon in the garden.",
      conflicts: [],
    });
  });

  it("makes a change both sides made once, as no conflict", () => {
    expect(mergeText("a b c", "a X c", "a X c")).toEqual({ text: "a X c", conflicts: [] });
  });

  it("keeps their words where both changed the same ones, handing back ours", () => {
    const base = "Meet on Monday at noon.";
    const ours = "Meet on Tuesday at noon.";
    const theirs = "Meet on Wednesday at noon.";
    expect(mergeText(base, ours, theirs)).toEqual({ text: theirs, conflicts: ["Tuesday"] });
  });

  it("hands back a blank conflict where ours only deleted what they changed", () => {
    expect(mergeText("keep old words here", "keep here", "keep new words here")).toEqual({
      text: "keep new words here",
      conflicts: [""],
    });
  });

  it("keeps whitespace, line breaks and accented words as they are", () => {
    const base = "  - Tiếng Việt\r\n\tthụt lề\n\n\nend";
    const ours = "  - Tiếng Việt có dấu\r\n\tthụt lề\n\n\nend";
    const theirs = "  - Tiếng Việt\r\n\tthụt lề sâu\n\n\nend";
    expect(mergeText(base, ours, theirs)).toEqual({
      text: "  - Tiếng Việt có dấu\r\n\tthụt lề sâu\n\n\nend",
      conflicts: [],
    });
  });

  it("merges into an empty base, handing back ours where both wrote", () => {
    expect(mergeText("", "mine", "theirs")).toEqual({ text: "theirs", conflicts: ["mine"] });
    expect(mergeText("", "", "theirs")).toEqual({ text: "theirs", conflicts: [] });
  });

  it("merges an insertion that extends the other side's at the same place", () => {
    expect(mergeText("hello", "hello, big, typed since", "hello, big")).toEqual({
      text: "hello, big, typed since",
      conflicts: [],
    });
  });

  it("merges a long paste into the middle of a long text in time", () => {
    const lines = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => `line ${from + i}\n`).join("");
    const base = lines(0, 10_000);
    const ours = lines(0, 5_000) + lines(100_000, 5_000) + lines(5_000, 5_000);
    const theirs = `${base}end\n`;
    expect(mergeText(base, ours, theirs)).toEqual({ text: `${ours}end\n`, conflicts: [] });
  });

  it("gives up when it can't finish in time", () => {
    expect(mergeText("a", "b", "c", 0)).toBeNull();
  });

  it("gives up on long texts of few distinct lines, reordered", () => {
    let seed = 1;
    const bit = () => ((seed = (seed * 48271) % 0x7fffffff) >> 7) & 1;
    const lines = Array.from({ length: 100_000 }, () => `${bit()}\n`);
    const base = lines.join("");
    const ours = lines.toReversed().join("");
    expect(mergeText(base, ours, base)).toBeNull();
  });

  it("gives up on one long line whose words both sides reordered", () => {
    let seed = 1;
    const word = () => ["a", "b"][((seed = (seed * 48271) % 0x7fffffff) >> 7) & 1];
    const words = Array.from({ length: 100_000 }, word);
    const base = words.join(" ");
    const ours = words.toReversed().join(" ");
    const theirs = `${words.slice(1).join(" ")} ${words[0]}`;
    expect(mergeText(base, ours, theirs)).toBeNull();
  });
});
