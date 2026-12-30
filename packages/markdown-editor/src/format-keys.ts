import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import {
  FORMAT_KEY_COMMANDS,
  FORMATS,
  HEADING_LEVELS,
  setHeading,
  type Format,
  type HeadingLevel,
} from "./markdown-format.ts";

/**
 * Each format's shortcut, `Mod` being Cmd on Apple devices and Ctrl elsewhere. Bold, italic and
 * a link have Obsidian's; the others, which Obsidian gives none, a word processor's.
 */
export const FORMAT_KEYS: Record<Format, string> = {
  bold: "Mod-b",
  italic: "Mod-i",
  strike: "Mod-Shift-x",
  code: "Mod-e",
  quote: "Mod-Shift-.",
  bulletList: "Mod-Shift-8",
  orderedList: "Mod-Shift-7",
  taskList: "Mod-Shift-9",
  link: "Mod-k",
  codeBlock: "Mod-Alt-c",
};

/** The shortcut that sets a heading of `level`, or with 0 makes the line plain text again. */
export const headingKey = (level: HeadingLevel) => `Mod-Alt-${level}`;

/**
 * The formats' and the heading levels' shortcuts, over CodeMirror's own keys that share them
 * (Mod-i selects a node).
 */
export const formatKeys = Prec.high(
  keymap.of([
    ...FORMATS.map((format) => ({
      key: FORMAT_KEYS[format],
      run: FORMAT_KEY_COMMANDS[format],
      preventDefault: true,
    })),
    ...HEADING_LEVELS.map((level) => ({
      key: headingKey(level),
      run: setHeading(level),
      preventDefault: true,
    })),
  ]),
);
