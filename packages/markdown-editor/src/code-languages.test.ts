// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it, vi } from "vitest";
import { codeParser, fencedLanguage, languageLabel } from "./code-languages.ts";
import { editorOf } from "../test/editor.ts";

describe("languageLabel", () => {
  // As measured in Obsidian: a language's name for its name or an alias, in any case; the name
  // as typed for a file extension or a name no language has.
  it.each([
    ["js", "JavaScript"],
    ["javascript", "JavaScript"],
    ["JS", "JavaScript"],
    ["ts", "TypeScript"],
    ["python", "Python"],
    ["Python", "Python"],
    ["py", "py"],
    ["rs", "rs"],
    ["md", "md"],
    ["markdown", "Markdown"],
    ["json", "JSON"],
    ["bash", "Shell"],
    ["c++", "C++"],
    ["cs", "C#"],
    ["yml", "YAML"],
    ["unknownlang", "unknownlang"],
  ])("reads %j as %j", (name, label) => {
    expect(languageLabel(name)).toBe(label);
  });
});

describe("fencedLanguage", () => {
  it("finds no language for a block that names none", () => {
    expect(fencedLanguage("")).toBeNull();
  });
});

describe("codeParser", () => {
  it("parses no code a block names no known language for", () => {
    expect(codeParser("")).toBeNull();
    expect(codeParser("py")).toBeNull();
  });

  it("parses a block's code by the first word of its info string", async () => {
    const language = fencedLanguage("js");
    await language?.load();
    expect(codeParser("js extra words")).toBe(language?.support?.language.parser);
  });
});

describe("a code block's code", () => {
  it("is highlighted once its language has loaded", async () => {
    await fencedLanguage("python")?.load();
    const editor = editorOf('```python\nreturn "s"\n```\nafter');
    editor.caretAt(editor.text().length);
    ensureSyntaxTree(editor.view.state, editor.text().length, 5000);
    editor.view.dispatch({});
    expect(editor.styled("tok-keyword")).toEqual(["return"]);
    expect(editor.styled("tok-string")).toEqual(['"s"']);
  });

  it("is highlighted when its language loads after the block is drawn", async () => {
    const editor = editorOf("```css\na { color: red }\n```\nafter");
    editor.caretAt(editor.text().length);
    expect(editor.styled("tok-propertyName")).toEqual([]);
    await fencedLanguage("css")?.load();
    // The parser started over once the language loaded; the view draws what it found.
    await vi.waitFor(() => {
      ensureSyntaxTree(editor.view.state, editor.text().length, 5000);
      editor.view.dispatch({});
      expect(editor.styled("tok-propertyName")).toEqual(["color"]);
    });
  });

  it("is plain in a block that names no known language", () => {
    const editor = editorOf('```py\nreturn "s"\n```\nafter');
    editor.caretAt(editor.text().length);
    expect(editor.styled("tok-keyword")).toEqual([]);
  });
});
