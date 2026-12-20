import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { codeBlocks } from "./code-block-syntax.ts";
import { markdownSyntax } from "./markdown-syntax.ts";

// Text this short is parsed whole as the state is made, the date stopped (test/setup.ts).
const stateOf = (doc: string) => EditorState.create({ doc, extensions: [markdownSyntax] });

const block = "a\n```js\nlet a\n```\nb";

describe("codeBlocks", () => {
  it("finds a closed block, its code and both fences", () => {
    const [found] = codeBlocks(stateOf(block));
    expect([found?.from, found?.to, found?.open.from, found?.close?.from]).toEqual([8, 13, 2, 14]);
  });

  it("finds an empty block, its code an empty range after the opening fence", () => {
    const [found] = codeBlocks(stateOf("```\n```"));
    expect([found?.from, found?.to, found?.close?.from]).toEqual([4, 4, 4]);
  });

  it("finds blocks in a list item and in a quote, fences after their markers", () => {
    for (const text of ["- ```\n  x\n  ```", "> ```\n> x\n> ```"]) {
      expect(codeBlocks(stateOf(text)).map((b) => b.open.from)).toEqual([2]);
    }
  });

  it("finds no fence to close a block none closes", () => {
    expect(codeBlocks(stateOf("- ```\n  x")).map((b) => b.close)).toEqual([null]);
  });
});
