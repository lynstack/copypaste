import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { codeBlocks } from "./code-block-syntax";
import { markdownSyntax } from "./markdown-syntax";

// Text this short is parsed whole as the state is made.
const stateOf = (doc: string) => EditorState.create({ doc, extensions: [markdownSyntax] });

const block = "a\n```js\nlet a\n```\nb";

describe("codeBlocks", () => {
  it("tucks a closed block with code between fences that stand alone", () => {
    expect(codeBlocks(stateOf(block)).map((b) => [b.from, b.to, b.tuckable])).toEqual([
      [8, 13, true],
    ]);
    expect(codeBlocks(stateOf("- item\n  ```\n  x\n  ```"))[0]?.tuckable).toBe(true);
  });

  it("leaves unclosed, empty and marker-led blocks untucked", () => {
    for (const text of ["```\nx", "```\n```", "- ```\n  x\n  ```", "> ```\n> x\n> ```"]) {
      expect(codeBlocks(stateOf(text))[0]?.tuckable).toBe(false);
    }
  });
});
