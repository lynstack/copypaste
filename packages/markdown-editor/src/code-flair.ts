import type { EditorState } from "@codemirror/state";
import { WidgetType, type EditorView } from "@codemirror/view";
import { languageLabel } from "./code-languages.ts";
import type { EditorPhrase } from "./phrases.ts";

/** How long the flair says the code was copied, and that it couldn't be, in ms. */
export const COPIED_SHOWN_MS = 1_500;
export const COPY_FAILED_SHOWN_MS = 4_000;

const phrase = (state: EditorState, key: EditorPhrase) => state.phrase(key);

/** The language a fence names: the first word after its backticks or tildes; "" for none. */
export function fenceLanguage(fence: string): string {
  return /^(?:`{3,}|~{3,})\s*(\S*)/.exec(fence)?.[1] ?? "";
}

const SVG = "http://www.w3.org/2000/svg";

/** Lucide's copy icon, which stands for the language a block doesn't name. */
function copyIcon() {
  const icon = document.createElementNS(SVG, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("cm-md-code-flair-icon");
  const rect = document.createElementNS(SVG, "rect");
  for (const [name, value] of Object.entries({
    x: "8",
    y: "8",
    width: "14",
    height: "14",
    rx: "2",
  })) {
    rect.setAttribute(name, value);
  }
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2");
  icon.append(rect, path);
  return icon;
}

/**
 * A closed code block's flair, in place of its hidden opening fence: the language it names
 * (`languageLabel`), or an icon, as a button that copies the code and says for a moment whether
 * it could.
 */
export class CodeFlair extends WidgetType {
  readonly language: string;
  /** The block's code, from its first line to its last, which the button copies. */
  readonly code: string;
  /** The button's name, in the editor's language when it was drawn. */
  readonly label: string;

  constructor(language: string, code: string, state: EditorState) {
    super();
    this.language = language;
    this.code = code;
    this.label = phrase(state, "Copy");
  }

  override eq(other: CodeFlair) {
    return (
      other.language === this.language && other.code === this.code && other.label === this.label
    );
  }

  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-md-code-flair";
    button.setAttribute("aria-label", this.label);
    // Focus stays in the text: the button is reached by its click, the code by the text.
    button.tabIndex = -1;
    const idle = () =>
      button.replaceChildren(this.language ? languageLabel(this.language) : copyIcon());
    idle();
    let shown: ReturnType<typeof setTimeout> | undefined;
    const say = (key: EditorPhrase, ms: number) => {
      button.textContent = phrase(view.state, key);
      clearTimeout(shown);
      shown = setTimeout(idle, ms);
    };
    // A press copies without moving the caret into the block, which would show its fences.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(this.code).then(
        () => say("Copied", COPIED_SHOWN_MS),
        () => say("Couldn't copy", COPY_FAILED_SHOWN_MS),
      );
    });
    return button;
  }
}
