// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { editorOf } from "../test/editor.ts";

describe("formatted Markdown", () => {
  it("styles each kind of span", () => {
    const editor = editorOf("**bold** *em* ~~gone~~ `code` [site](https://a.test) x");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-strong")).toEqual(["bold"]);
    expect(editor.styled("cm-md-em")).toEqual(["em"]);
    expect(editor.styled("cm-md-strike")).toEqual(["gone"]);
    expect(editor.styled("cm-md-code")).toEqual(["code"]);
    expect(editor.styled("cm-md-link")).toEqual(["site"]);
  });

  // As measured in Obsidian: a span's markup shows with the caret on either of its edges.
  it.each([
    ["one before the span", 3, ["bold"]],
    ["on its opening edge", 4, ["**bold**"]],
    ["inside its marks", 5, ["**bold**"]],
    ["in its text", 8, ["**bold**"]],
    ["on its closing edge", 12, ["**bold**"]],
    ["one after the span", 13, ["bold"]],
  ])("shows a span's markup with the caret %s", (_case, caret, shown) => {
    const editor = editorOf("say **bold** end");
    editor.caretAt(caret);
    expect(editor.styled("cm-md-strong")).toEqual(shown);
  });

  it("shows the markup of each span a selection reaches, and of no other", () => {
    const editor = editorOf("aa **b** cc *d* ee");
    editor.view.dispatch({ selection: { anchor: 10, head: 12 } });
    expect(editor.styled("cm-md-strong")).toEqual(["b"]);
    expect(editor.styled("cm-md-em")).toEqual(["*d*"]);
  });

  it("shows the markup of the span the caret reveals, and not of the next one", () => {
    const editor = editorOf("**b** and *d*");
    editor.caretAt(0);
    expect(editor.styled("cm-md-strong")).toEqual(["**b**"]);
    expect(editor.styled("cm-md-em")).toEqual(["d"]);
  });

  it("shows the markup of the spans inside one the caret reveals", () => {
    const editor = editorOf("a *x **b** y* c");
    editor.caretAt(2);
    expect(editor.styled("cm-md-strong")).toEqual(["**b**"]);
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-strong")).toEqual(["b"]);
  });

  it("shows a link's address only with the caret on the link", () => {
    const editor = editorOf("x [site](https://a.test) y");
    editor.caretAt(0);
    expect(editor.styled("cm-md-link")).toEqual(["site"]);
    editor.caretAt(24);
    expect(editor.styled("cm-md-link")).toEqual(["[site](https://a.test)"]);
  });

  it("hides an escape's backslash off the caret", () => {
    const editor = editorOf("p \\*not\\* q");
    editor.caretAt(0);
    expect(editor.field().textContent).toBe("p *not* q");
    editor.caretAt(2);
    expect(editor.field().textContent).toBe("p \\*not* q");
  });

  it("draws a span as soon as it is closed, its markup hidden once the caret leaves it", () => {
    const editor = editorOf("a `code");
    editor.type(7, "`");
    expect(editor.styled("cm-md-code")).toEqual(["`code`"]);
    editor.caretAt(0);
    expect(editor.styled("cm-md-code")).toEqual(["code"]);
  });

  it("styles a link in angle brackets, hiding them off the caret", () => {
    const editor = editorOf("see <https://a.test> now");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-link")).toEqual(["https://a.test"]);
  });

  it("hides a link's title with its address", () => {
    const editor = editorOf('x [site](https://a.test "Title") y');
    editor.caretAt(0);
    expect(editor.field().textContent).toBe("x site y");
  });

  it("styles bare links", () => {
    const editor = editorOf("see https://a.test/x now");
    expect(editor.styled("cm-md-link")).toEqual(["https://a.test/x"]);
  });

  it("leaves a link definition's address and title as typed", () => {
    const editor = editorOf('[a][b]\n\n[b]: https://a.test "Title"\n\nafter');
    editor.caretAt(editor.text().length);
    expect(editor.field().textContent).toContain('[b]: https://a.test "Title"');
  });

  it("leaves images and reference links as typed", () => {
    const editor = editorOf("![alt](https://a.test/i.png) [a][b]\n\n[b]: https://a.test");
    editor.caretAt(editor.text().length);
    expect(editor.field().textContent).toContain("![alt](https://a.test/i.png) [a][b]");
  });

  it("draws a code block as a box, its fences hidden until the caret is in it", () => {
    const editor = editorOf("```js\nlet a\n```\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-block")).toEqual(["JavaScript", "let a", ""]);
    editor.caretAt(8);
    expect(editor.styled("cm-md-block")).toEqual(["```js", "let a", "```"]);
  });

  it("draws a fence with none to close it as typed, and the text after it as text", () => {
    const editor = editorOf("intro\n``\nlater words");
    editor.type(8, "`");
    expect(editor.field().textContent).toBe("intro```later words");
    expect(editor.styled("cm-md-block")).toEqual([]);
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-block")).toEqual([]);
  });

  it("keeps the formatting of the text after a fence none closes", () => {
    const editor = editorOf("intro\n``\n**later**");
    editor.type(8, "`");
    expect(editor.field().textContent).toBe("intro```later");
    expect(editor.styled("cm-md-strong")).toEqual(["later"]);
  });

  it("makes a block of a fence once another closes it, leaving the text after it out", () => {
    const editor = editorOf("intro\n```\nlater words");
    editor.type(9, "\n\n```");
    editor.caretAt(0);
    expect(editor.text()).toBe("intro\n```\n\n```\nlater words");
    expect(editor.styled("cm-md-block")).toEqual(["", "", ""]);
  });

  it("draws a heading by its level and hides its marker off its line", () => {
    const editor = editorOf("# Title\n## Sub\n#### Small\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-h1")).toEqual(["Title"]);
    expect(editor.styled("cm-md-h2")).toEqual(["Sub"]);
    expect(editor.styled("cm-md-heading")).toEqual(["Title", "Sub", "Small"]);
    // Levels 4 to 6 are bold, at the text's size.
    expect(editor.styled("cm-md-h4")).toEqual([]);
    editor.caretAt(7);
    expect(editor.styled("cm-md-h1")).toEqual(["# Title"]);
    editor.caretAt(8);
    expect(editor.styled("cm-md-h1")).toEqual(["Title"]);
  });

  it("hides a heading's marker with the tab after it", () => {
    const editor = editorOf("#\tTitle\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-h1")).toEqual(["Title"]);
  });

  it("leaves an underlined heading's marker as typed", () => {
    const editor = editorOf("Title\n===\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-heading")).toEqual([]);
    expect(editor.field().textContent).toContain("===");
  });

  it("keeps a heading's closing marker", () => {
    const editor = editorOf("# Title #\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-h1")).toEqual(["Title #"]);
  });

  it("draws a task's marker as a box named by its text, done ones struck", () => {
    const editor = editorOf("- [x] Bump\n- [ ] Rotate key");
    editor.caretAt(editor.text().length);
    const boxes = editor.boxes();
    expect(boxes.map((box) => box.checked)).toEqual([true, false]);
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(["Bump", "Rotate key"]);
    expect(editor.styled("cm-md-done")).toEqual(["Bump"]);
  });

  it("keeps the marker of an item with no text yet", () => {
    const editor = editorOf("-\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-bullet")).toEqual(["-"]);
  });

  // As measured in Obsidian: `- [ ]` shows with the caret anywhere from the line's start to
  // after `]`, and the box comes back with the caret past it.
  it.each([
    [0, "- [ ] a- bafter"],
    [5, "- [ ] a- bafter"],
    [6, " a- bafter"],
    [13, " a- bafter"],
  ])("draws a task's marker as a box, shown as typed with the caret at %i", (caret, text) => {
    const editor = editorOf("- [ ] a\n- b\nafter");
    editor.caretAt(caret);
    // The box shows no text: the task's line reads from the space before its own.
    expect(editor.field().textContent).toBe(text);
    expect(editor.boxes()).toHaveLength(caret <= 5 ? 0 : 1);
    // As typed, the task's dash is styled as a list's marker; boxed, it is hidden.
    expect(editor.styled("cm-md-list-mark")).toEqual(caret <= 5 ? ["-"] : []);
  });

  it("draws a task's heading as one, its box named without the heading's marks", () => {
    const editor = editorOf("- [x] ## Title\n\nend");
    editor.caretAt(editor.text().length);
    expect(editor.styled("cm-md-h2")).toEqual([" Title"]);
    expect(editor.box().getAttribute("aria-label")).toBe("Title");
    editor.caretAt(10);
    expect(editor.styled("cm-md-h2")).toEqual([" ## Title"]);
  });

  it("names a task's box by all of its text where that is no heading", () => {
    const nameOf = (task: string) => {
      const editor = editorOf(`${task}\n\nend`);
      editor.caretAt(editor.text().length);
      return editor.box().getAttribute("aria-label");
    };
    expect(nameOf("- [ ] a # b")).toBe("a # b");
    expect(nameOf("- [ ] #  b")).toBe("b");
  });

  it("ticks and unticks a task by its box, in the text", () => {
    const editor = editorOf("- [ ] Rotate");
    editor.caretAt(editor.text().length);
    const box = () => editor.box();
    // Pressed, not tabbed to: focus stays in the text.
    expect(box().tabIndex).toBe(-1);
    editor.mouseDown(box());
    expect(editor.text()).toBe("- [x] Rotate");
    expect(box().checked).toBe(true);
    editor.mouseDown(box());
    expect(editor.text()).toBe("- [ ] Rotate");
    expect(box().checked).toBe(false);
  });

  it("names a task's box anew as its text changes", () => {
    const editor = editorOf("- [ ] Rotate");
    editor.caretAt(editor.text().length);
    editor.type(editor.text().length, " keys");
    expect(editor.box().getAttribute("aria-label")).toBe("Rotate keys");
  });

  it("leaves a click elsewhere in the text to the editor", () => {
    const editor = editorOf("- [ ] Rotate");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    editor.field().dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
  });

  it("ticks a task by the main button alone", () => {
    const editor = editorOf("- [ ] Rotate");
    editor.caretAt(editor.text().length);
    editor.mouseDown(editor.box(), 2);
    expect(editor.text()).toBe("- [ ] Rotate");
  });

  it("leaves a task alone when the text is read-only, its box too", () => {
    const editor = editorOf("- [ ] Rotate", { readOnly: true });
    editor.caretAt(editor.text().length);
    const box = editor.box();
    editor.mouseDown(box);
    box.click();
    expect(editor.text()).toBe("- [ ] Rotate");
    expect(box.checked).toBe(false);
  });
});

/** An editor on `doc` with the caret at `caret`. */
function viewOf(doc: string, caret: number) {
  const editor = editorOf(doc);
  editor.caretAt(caret);
  return editor;
}

// As measured in Obsidian: each marker shows as typed with the caret on it, edges included.
describe("a bullet", () => {
  it.each([
    [0, [], ["-"]],
    [1, [], ["-"]],
    [2, ["-"], []],
    [8, ["-"], []],
  ])(
    "draws its marker as a dot with the caret at %i, unless the caret is on it",
    (caret, dots, typed) => {
      const view = viewOf("- item\nzz", caret);
      expect(view.styled("cm-md-bullet")).toEqual(dots);
      expect(view.styled("cm-md-list-mark")).toEqual(typed);
    },
  );

  it("is a list's alone: an ordered item's number stays as typed", () => {
    const view = viewOf("1. one\nzz", 8);
    expect(view.styled("cm-md-bullet")).toEqual([]);
    expect(view.styled("cm-md-list-mark")).toEqual(["1."]);
  });

  it("keeps its marker's character, so the text doesn't move as it shows", () => {
    expect(viewOf("- item\nzz", 8).field().textContent).toBe("- itemzz");
  });
});

describe("a quote's marker", () => {
  it.each([
    [0, [], ["> "]],
    [2, [], ["> "]],
    [3, ["> "], []],
  ])(
    "keeps its room but isn't drawn with the caret at %i, unless the caret is on it",
    (caret, unseen, typed) => {
      const view = viewOf("> quoted\nzz", caret);
      expect(view.styled("cm-md-transparent")).toEqual(unseen);
      expect(view.styled("cm-md-list-mark")).toEqual(typed);
      expect(view.styled("cm-md-quote")).toEqual(["> quoted"]);
    },
  );

  it("keeps the room of a marker no space follows, alone", () => {
    const view = viewOf(">quoted\nzz", 9);
    expect(view.styled("cm-md-transparent")).toEqual([">"]);
  });

  it("keeps the room of the tab after it", () => {
    const view = viewOf(">\tquoted\nzz", 10);
    expect(view.styled("cm-md-transparent")).toEqual([">\t"]);
  });
});

describe("a thematic break", () => {
  it.each(["---", "***", "___"])("draws %s as a rule off the caret's line", (marks) => {
    const view = viewOf(`a\n\n${marks}\n\nb`, 0);
    expect(view.field().querySelectorAll("hr.cm-md-rule")).toHaveLength(1);
    expect(view.field().textContent).not.toContain(marks);
  });

  it.each([3, 4, 6])("shows as typed with the caret at %i, on its line", (caret) => {
    const view = viewOf("a\n\n---\n\nb", caret);
    expect(view.field().querySelectorAll("hr")).toHaveLength(0);
    expect(view.styled("cm-md-rule-mark")).toEqual(["---"]);
  });

  it("draws a rule again once the caret leaves its line", () => {
    const view = viewOf("a\n\n---\n\nb", 4);
    view.caretAt(0);
    expect(view.field().querySelectorAll("hr.cm-md-rule")).toHaveLength(1);
  });
});
