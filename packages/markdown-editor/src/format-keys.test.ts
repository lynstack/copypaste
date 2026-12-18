import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { FORMAT_KEYS, formatKeys, headingKey } from "./format-keys.ts";
import { FORMATS, HEADING_LEVELS } from "./markdown-format.ts";
import { markdownSyntax } from "./markdown-syntax.ts";

/** The code of a key no letter or digit names, which a keymap reads where Shift changes it. */
const KEY_CODES: Readonly<Record<string, number>> = { ".": 190 };

/** The text after pressing `key`, as a keymap names it, in an editor of `text`. */
function pressed(key: string, text: string, extensions: Extension = []) {
  const state = EditorState.create({
    doc: text,
    extensions: [markdownSyntax, formatKeys, extensions],
  });
  const view = new EditorView({ state, parent: document.body });
  const name = key.slice(key.lastIndexOf("-") + 1);
  const event = new KeyboardEvent("keydown", {
    key: name,
    ctrlKey: key.includes("Mod-"),
    altKey: key.includes("Alt-"),
    shiftKey: key.includes("Shift-"),
    bubbles: true,
    cancelable: true,
  });
  const keyCode = KEY_CODES[name] ?? name.toUpperCase().charCodeAt(0);
  Object.defineProperty(event, "keyCode", { value: keyCode });
  view.contentDOM.dispatchEvent(event);
  const after = view.state.doc.toString();
  view.destroy();
  return { text: after, prevented: event.defaultPrevented };
}

describe("formatKeys", () => {
  it.each(FORMATS)("runs the command of %s at its shortcut", (format) => {
    const { text, prevented } = pressed(FORMAT_KEYS[format], "a");
    expect(text).not.toBe("a");
    expect(prevented).toBe(true);
  });

  it("runs bold's command at its shortcut", () => {
    expect(pressed(FORMAT_KEYS.bold, "").text).toBe("****");
  });

  it.each([FORMAT_KEYS.bold, headingKey(1)])(
    "keeps %s from the browser in read-only text, which it leaves alone",
    (key) => {
      expect(pressed(key, "a", EditorState.readOnly.of(true))).toEqual({
        text: "a",
        prevented: true,
      });
    },
  );

  it.each(HEADING_LEVELS)("sets a heading of level %i at its shortcut", (level) => {
    const hashes = level > 0 ? `${"#".repeat(level)} ` : "";
    expect(pressed(headingKey(level), "## a")).toEqual({ text: `${hashes}a`, prevented: true });
  });
});
