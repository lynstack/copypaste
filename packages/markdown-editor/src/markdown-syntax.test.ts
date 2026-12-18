import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownSyntax } from "./markdown-syntax.ts";

function nodeNames(text: string): string[] {
  const state = EditorState.create({ doc: text, extensions: [markdownSyntax] });
  const names: string[] = [];
  syntaxTree(state).iterate({ enter: (node) => void names.push(node.name) });
  return names;
}

describe("markdownSyntax", () => {
  it("reads strikethrough and bare links, besides CommonMark", () => {
    expect(nodeNames("~~gone~~")).toContain("Strikethrough");
    expect(nodeNames("see https://example.test now")).toContain("URL");
    expect(nodeNames("**bold** *em* `code`")).toEqual(
      expect.arrayContaining(["StrongEmphasis", "Emphasis", "InlineCode"]),
    );
  });

  it("reads a single tilde as itself", () => {
    expect(nodeNames("~not struck~")).not.toContain("Strikethrough");
  });
});
