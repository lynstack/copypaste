import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { revealed } from "./reveal.ts";

const OPENABLE = new Set(["http:", "https:", "mailto:"]);
/** Syntax nodes that hold a `URL`: `[text](url)` and `<url>`. */
const LINKS = new Set(["Link", "Autolink"]);

/** The address `text` names, when it is a web or mail address; null for anything else. */
export function openableUrl(text: string): string | null {
  const bare = text.replace(/^<(.*)>$/, "$1");
  const href = /^[a-z][a-z\d+.-]*:/i.test(bare)
    ? bare
    : /^www\./i.test(bare)
      ? `https://${bare}`
      : /^[^\s@/]+@[^\s@/]+$/.test(bare)
        ? `mailto:${bare}`
        : null;
  if (href === null) return null;
  try {
    const url = new URL(href);
    const addressed = url.protocol !== "mailto:" || url.pathname !== "";
    return OPENABLE.has(url.protocol) && addressed ? url.href : null;
  } catch {
    // Not a valid address: it is shown as typed and never opened.
    return null;
  }
}

/**
 * The innermost link at `pos` in the parsed Markdown (a `[text](url)`, a `<url>`, or an address
 * alone): its range and the address it opens, null when that can't be opened. Null on no link.
 */
function linkNodeAt(state: EditorState, pos: number) {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node = tree.resolveInner(pos, side); node.parent; node = node.parent) {
      const url = node.name === "URL" ? node : LINKS.has(node.name) && node.getChild("URL");
      if (url) {
        return { from: node.from, to: node.to, url: openableUrl(state.sliceDoc(url.from, url.to)) };
      }
    }
  }
  return null;
}

/** The address of the link at `pos` in the parsed Markdown, when it can be opened; else null. */
export function linkAt(state: EditorState, pos: number): string | null {
  return linkNodeAt(state, pos)?.url ?? null;
}

/** Opens `url` in a new tab that can't reach this page and isn't told where it came from. */
export function openLink(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Ctrl, or Cmd on Apple devices, held alone with the press: as editors and browsers open links. */
const opensAnyLink = (event: MouseEvent) =>
  /Mac|iPhone|iPad/.test(navigator.userAgent) ? event.metaKey : event.ctrlKey;

/**
 * A press on a link opens it, as in Obsidian, without moving the caret: a plain press where the
 * link is drawn with its syntax hidden; where it shows (`revealed`: at the caret, or everywhere
 * in Source mode) a plain press places the caret, and Ctrl-click (Cmd-click on Apple devices)
 * opens it. Shift and Alt presses select, as anywhere.
 */
export const linkClicks = EditorView.domEventHandlers({
  mousedown: (event, view) => {
    if (event.button !== 0 || event.shiftKey || event.altKey) return false;
    const drawn = event.target instanceof Element && event.target.closest(".cm-md-link");
    if (!drawn) return false;
    const link = linkNodeAt(view.state, view.posAtDOM(drawn));
    if (!link?.url) return false;
    if (!opensAnyLink(event) && revealed(view.state, link.from, link.to)) return false;
    openLink(link.url);
    return true;
  },
});
