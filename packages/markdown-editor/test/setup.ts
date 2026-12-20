import { stopDate } from "@copypaste/vitest-config";
import { afterEach, beforeEach } from "vitest";
import { destroyEditors } from "./editor.ts";
import { fencedLanguage } from "../src/code-languages.ts";

// The code blocks tests draw name JavaScript: loaded first, it can't load mid-test and reparse
// a block the test is looking at. A test of a language loading late names another.
await fencedLanguage("js")?.load();

// A text is parsed as far as CodeMirror is asked to, however slow the machine.
beforeEach(() => stopDate());

// Each test starts with no editor left from the one before.
afterEach(() => destroyEditors());

// jsdom has no layout, so it leaves out Range's geometry, which CodeMirror measures text with
// when a key moves the caret by what is drawn.
if (typeof Range !== "undefined") {
  const range: Partial<Range> = Range.prototype;
  if (!range.getClientRects) {
    Object.assign(Range.prototype, {
      getClientRects: () => Object.assign([], { item: () => null }),
      getBoundingClientRect: () => new DOMRect(),
    });
  }
}
