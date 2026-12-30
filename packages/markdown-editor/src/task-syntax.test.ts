import { syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { stateOf } from "../test/commands.ts";

/** The nodes in `text`'s list items, each as its name and its text. */
function nodesIn(text: string) {
  const state = stateOf(text);
  const nodes: string[] = [];
  syntaxTree(state).iterate({
    enter: ({ name, from, to }) => {
      if (/^(ATX|Setext|HeaderMark|Task|Paragraph|Strong|HorizontalRule)/.test(name)) {
        nodes.push(`${name}: ${state.sliceDoc(from, to)}`);
      }
    },
  });
  return nodes;
}

describe("a heading in a task", () => {
  it.each([1, 2, 3, 4, 5, 6])("is read at level %i", (level) => {
    const marks = "#".repeat(level);
    expect(nodesIn(`- [ ] ${marks} a **b**`)).toEqual([
      `Task: [ ] ${marks} a **b**`,
      "TaskMarker: [ ]",
      `ATXHeading${level}: ${marks} a **b**`,
      `HeaderMark: ${marks}`,
      "StrongEmphasis: **b**",
    ]);
  });

  it.each([
    ["done, in a numbered item", "1. [x] # a", "ATXHeading1: # a"],
    ["past more than one space", "- [ ]   # a", "ATXHeading1: # a"],
    ["with no text yet", "- [ ] #", "ATXHeading1: #"],
    ["in a quote", "> - [ ] # a", "ATXHeading1: # a"],
  ])("is read %s", (_case, text, heading) => {
    expect(nodesIn(text)).toContain(heading);
  });

  it.each([
    ["a run of #s after a space", "- [ ] # a ##", ["#", "##"]],
    ["spaces after that run", "- [ ] # a ## ", ["#", "##"]],
    ["a run right after its own", "- [ ] # #", ["#", "#"]],
    ["no #s of its last word", "- [ ] # a#", ["#"]],
    ["none where it has no text", "- [ ] ##", ["##"]],
  ])("ends in %s", (_case, text, marks) => {
    const read = nodesIn(text).filter((node) => node.startsWith("HeaderMark"));
    expect(read).toEqual(marks.map((mark) => `HeaderMark: ${mark}`));
  });

  it("is one line: the next is text of its own", () => {
    expect(nodesIn("- [ ] # a\n  b")).toEqual([
      "Task: [ ] # a",
      "TaskMarker: [ ]",
      "ATXHeading1: # a",
      "HeaderMark: #",
      "Paragraph: b",
    ]);
    expect(nodesIn("- [ ] # a\n  ---")).toContain("HorizontalRule: ---");
  });

  it.each([
    ["seven #s", "- [ ] ####### a"],
    ["no space after the #", "- [ ] #a"],
    ["a # later in its text", "- [ ] a # b"],
    ["a box later in it", "- [ ] a [ ] # b"],
  ])("is none with %s", (_case, text) => {
    expect(nodesIn(text)).toEqual([`Task: ${text.slice(2)}`, "TaskMarker: [ ]"]);
  });

  it("is none outside a list", () => {
    expect(nodesIn("[ ] # a")).toEqual(["Paragraph: [ ] # a"]);
    expect(nodesIn("- a [ ] # b")).toEqual(["Paragraph: a [ ] # b"]);
  });
});
