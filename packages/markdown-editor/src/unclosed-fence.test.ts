import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { fastestInTurn, HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { markdownSyntax } from "./markdown-syntax.ts";

const stateOf = (doc: string) => EditorState.create({ doc, extensions: [markdownSyntax] });

/** The whole text's tree, parsed to the end. */
const treeOf = (state: EditorState) =>
  ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);

/** How many times slower than plain lines fenced ones may parse; they measure about 1 to 2. */
const FENCES_SLOWER_AT_MOST = 5;

/**
 * The fastest of a few full parses of `doc` and of `baseline`, taken in turn, in ms, and the tree
 * `doc`'s parse read.
 */
function fastestParses(doc: string, baseline: string) {
  const parse = (text: string) => () => treeOf(stateOf(text));
  const { ms, baselineMs, value } = fastestInTurn(parse(doc), parse(baseline));
  return { ms, baselineMs, tree: value };
}

/** The names of the nodes in the tree, in order. */
const names = (state: EditorState) => {
  const found: string[] = [];
  treeOf(state).iterate({ enter: (node) => void found.push(node.name) });
  return found;
};

/** Every node of the tree, with where it starts and ends, in order. */
const nodesOf = (state: EditorState) => {
  const found: string[] = [];
  treeOf(state).iterate({
    enter: (node) => void found.push(`${node.name}@${node.from}-${node.to}`),
  });
  return found.join(" ");
};

/**
 * Steps the clock on by `step` ms with every look at it. CodeMirror parses in slices timed by
 * `Date.now` and resumes from the tree each one took, so this cuts parses short at the same
 * points on any machine.
 */
const stepClockBy = (step: number) => {
  let now = 0;
  return vi.spyOn(Date, "now").mockImplementation(() => (now += step));
};

/** The tree's nodes as a fresh parse of the text reads them. */
const parsedAfresh = (state: EditorState) => nodesOf(stateOf(state.doc.toString()));

describe("a fence none closes", () => {
  it("ends at its own line, so the text after it is read as Markdown", () => {
    const state = stateOf("intro\n```js\n**later** and `code`\n- item");
    expect(names(state)).toEqual(
      expect.arrayContaining(["StrongEmphasis", "InlineCode", "BulletList", "ListItem"]),
    );
    const fence = syntaxTree(state).resolveInner(9, 1);
    expect(fence.parent?.name).toBe("FencedCode");
    expect(fence.parent?.to).toBe(11);
  });

  it("leaves a closed block's code as code", () => {
    expect(
      names(stateOf("```\n**not bold**\n```\n**bold**")).filter((n) => n === "StrongEmphasis"),
    ).toHaveLength(1);
    expect(names(stateOf("```\n**x**\n ```  \nafter"))).not.toContain("StrongEmphasis");
  });

  it("is closed only by a fence of its own kind, at least as long", () => {
    expect(names(stateOf("````\n**a**\n```"))).toContain("StrongEmphasis");
    expect(names(stateOf("```\n**a**\n~~~"))).toContain("StrongEmphasis");
    expect(names(stateOf("```\n**a**\n    ```"))).toContain("StrongEmphasis");
    expect(names(stateOf("```\n**a**\n````"))).not.toContain("StrongEmphasis");
  });

  it("is closed by a fence however far down, and not by a longer line that starts like one", () => {
    expect(names(stateOf(`\`\`\`\n**a**\n${"x\n".repeat(2000)}\`\`\``))).not.toContain(
      "StrongEmphasis",
    );
    expect(names(stateOf(`\`\`\`\n${"x\n".repeat(2000)}\`\`\`x\n**a**`))).toContain(
      "StrongEmphasis",
    );
  });

  it("ends lines only at line breaks, as the parser does", () => {
    expect(names(stateOf("```\n**a**\nx\u2028```"))).toContain("StrongEmphasis");
  });

  it("ends each of several at its own line", () => {
    const state = stateOf("```a\n**b**\n~~~\n**c**\n```b\n**d**");
    expect(names(state).filter((n) => n === "StrongEmphasis")).toHaveLength(3);
    expect(names(state).filter((n) => n === "FencedCode")).toHaveLength(3);
  });

  // Twelve parses of long texts: under the full suite's load they take seconds.
  it(
    "parses thousands of them in about the time text without them takes",
    { timeout: HEAVY_TEST_TIMEOUT_MS },
    () => {
      const fences = "```a\n".repeat(10_000);
      const blocks = `\`\`\`js\n${"let a = 1;\n".repeat(20)}`.repeat(2000);
      for (const text of [fences, blocks]) {
        // Compared with the same lines unfenced, parsed in turn, so a machine busy with other
        // tests slows both: a parse gone quadratic takes hundreds of times longer.
        const unfenced = text.replaceAll("```", "---");
        const { ms, baselineMs, tree } = fastestParses(text, unfenced);
        expect(ms).toBeLessThan(FENCES_SLOWER_AT_MOST * baselineMs);
        let nodes = 0;
        tree.iterate({ enter: () => void nodes++ });
        expect(nodes).toBeLessThan(text.split("\n").length * 4);
      }
    },
  );

  it("reads a block closed further down inside the text after it", () => {
    const state = stateOf("````\n**a**\n```\nx\n```");
    const fences = names(state).filter((n) => n === "FencedCode");
    expect(fences).toHaveLength(2);
    expect(names(state)).toContain("StrongEmphasis");
  });

  it("reads as a fresh parse does after each edit that opens or closes it", () => {
    // Long enough on each side of an edit for the parser to reuse what it parsed before.
    const intro = `${"intro ".repeat(40)}\n`;
    const fence = intro.length;
    let state = stateOf(`${intro}\n${"**later** ".repeat(40)}\n\n`);
    const atEnd = (insert: string) => ({ from: state.doc.length, insert });
    const edits = [
      () => ({ from: fence, insert: "```" }),
      // Past the blank lines after the last text the fence holds.
      () => atEnd("```"),
      () => ({ from: fence, to: fence + 3 }),
      () => ({ from: fence, insert: "~~~" }),
      () => atEnd("\n\n**more**"),
      () => atEnd("\n~~~"),
    ];
    for (const edit of edits) {
      state = state.update({ changes: edit() }).state;
      expect(nodesOf(state)).toBe(parsedAfresh(state));
    }
  });

  it("reads as a fresh parse does after a char is typed and deleted again and again", () => {
    let state = stateOf("````\n \n ```\n```\n");
    for (let i = 0; i < 200; i++) {
      state = state.update({ changes: { from: 6, insert: "x" } }).state;
      state = state.update({ changes: { from: 6, to: 7 } }).state;
    }
    expect(nodesOf(state)).toBe(parsedAfresh(state));
  });

  it("reads as a fresh parse does after an edit that makes a later fence close a held one", () => {
    const prose = "words ".repeat(170);
    const text = `\`\`\`\`\`\`\`\`\`\`\n${prose}\n\`\`\`\n${prose}\n${"`".repeat(40)}x\n${prose}`;
    let state = stateOf(text);
    const at = text.indexOf("`".repeat(40));
    state = state.update({ changes: { from: at, to: at + 41, insert: "`".repeat(9) } }).state;
    expect(nodesOf(state)).toBe(parsedAfresh(state));
  });

  it("reads a held fence again once a fence typed far below closes it", () => {
    // Its blank lines let the parser reuse the blocks above the edit.
    let state = stateOf(`\`\`\`\`\n\`\`\`\n${"words\n\n".repeat(100)}`);
    state = state.update({ changes: { from: state.doc.length, insert: "```" } }).state;
    expect(nodesOf(state)).toBe(parsedAfresh(state));
  });

  const steps = Array.from({ length: 30 }, (_, i) => i + 1);
  const endings = [
    { last: "a line of words", end: "" },
    { last: "a blank line", end: "\n" },
  ];
  it.each(steps.flatMap((step) => endings.map((ending) => ({ step, ...ending }))))(
    "reads as a fresh parse does after an edit, its parses cut short every $step ms, $last last",
    ({ step, end }) => {
      const prose = "words ".repeat(170);
      const text = `\`\`\`\`\`\`\`\`\`\`\n${prose}\n\`\`\`\n${prose}\n${"`".repeat(40)}x\n${prose}${end}`;
      const at = text.indexOf("`".repeat(40));
      const clock = stepClockBy(step);
      let state = stateOf(text);
      state = state.update({ changes: { from: at, to: at + 41, insert: "`".repeat(9) } }).state;
      const edited = nodesOf(state);
      clock.mockRestore();
      expect(edited).toBe(parsedAfresh(state));
    },
  );

  it.each([
    {
      name: "a held block before blank lines",
      step: 6,
      text: "> q\n````\n ```\n````\n> q\n\n````\n~~~\n~~~\n\n```js",
      change: { from: 15, insert: "`" },
    },
    {
      name: "the fence's own line",
      step: 23,
      text: "> q\n~~~\n",
      change: { from: 1, insert: "\n" },
    },
    {
      name: "a quote that ends the text",
      step: 18,
      text: "````\n\n\n`- item\n> ",
      change: { from: 4, insert: "\n\n" },
    },
  ])("holds the rest of the text in one node after a parse cut at $name", (cut) => {
    const clock = stepClockBy(cut.step);
    const state = stateOf(cut.text).update({ changes: cut.change }).state;
    const edited = nodesOf(state);
    clock.mockRestore();
    expect(edited).toBe(parsedAfresh(state));
  });

  // Six thousand parses: under the full suite's load they take seconds.
  it(
    "reads as a fresh parse does after random edits to random text, its parses cut short",
    { timeout: HEAVY_TEST_TIMEOUT_MS },
    () => {
      // A seeded generator, so a failure repeats.
      let seed = 7;
      const random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
      };
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
      const parts = ["```", "````", "~~~", "```js", " ```", "**a** b", "- item", "> q", "", "x"];
      const typed = ["`", "~", "\n", "x", "```\n", "\n\n", " "];
      for (let doc = 0; doc < 300; doc++) {
        const lines = Array.from({ length: 3 + Math.floor(random() * 60) }, () => pick(parts));
        const step = 1 + (doc % 25);
        let clock = stepClockBy(step);
        let state = stateOf(lines.join("\n"));
        for (let edit = 0; edit < 10; edit++) {
          const from = Math.floor(random() * (state.doc.length + 1));
          const remove = random() < 0.4 ? Math.min(3, state.doc.length - from) : 0;
          const insert = remove > 0 && random() < 0.5 ? "" : pick(typed);
          state = state.update({ changes: { from, to: from + remove, insert } }).state;
          const edited = nodesOf(state);
          clock.mockRestore();
          expect(edited).toBe(parsedAfresh(state));
          clock = stepClockBy(step);
        }
        clock.mockRestore();
      }
    },
  );

  it("keeps a fence in a list item running to the item's end", () => {
    expect(names(stateOf("- ```\n  **a**"))).not.toContain("StrongEmphasis");
  });
});
