import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { FORMAT_COMMANDS, FORMATS, type Format } from "./markdown-format";

/** Each format's shortcut, `Mod` being Cmd on Apple devices and Ctrl elsewhere. */
export const FORMAT_KEYS: Record<Format, string> = {
  bold: "Mod-b",
  italic: "Mod-i",
  strike: "Mod-Shift-x",
  code: "Mod-e",
  heading: "Mod-Alt-1",
  quote: "Mod-Shift-.",
  bulletList: "Mod-Shift-8",
  orderedList: "Mod-Shift-7",
  taskList: "Mod-Shift-9",
  link: "Mod-k",
  codeBlock: "Mod-Alt-c",
};

/** The formats' shortcuts, over CodeMirror's own keys that share them (Mod-i selects a node). */
export const formatKeys = Prec.high(
  keymap.of(
    FORMATS.map((format) => ({
      key: FORMAT_KEYS[format],
      run: FORMAT_COMMANDS[format],
      preventDefault: true,
    })),
  ),
);
