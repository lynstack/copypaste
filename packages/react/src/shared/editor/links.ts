import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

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

/** The address of the link at `pos` in the parsed Markdown, when it can be opened; else null. */
export function linkAt(state: EditorState, pos: number): string | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node = tree.resolveInner(pos, side); node.parent; node = node.parent) {
      const url = node.name === "URL" ? node : LINKS.has(node.name) && node.getChild("URL");
      if (url) return openableUrl(state.sliceDoc(url.from, url.to));
    }
  }
  return null;
}

/** Opens `url` in a new tab that can't reach this page and isn't told where it came from. */
export function openLink(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}
