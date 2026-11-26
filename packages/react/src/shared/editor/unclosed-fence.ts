import type { BlockContext, Line, MarkdownConfig } from "@lezer/markdown";

type Input = Parameters<NonNullable<MarkdownConfig["wrap"]>>[1];

/** The node holding the first fence none closes and everything after it, read as Markdown. */
export const UNCLOSED_FENCE = "UnclosedFence";
/** An empty node on the text's last line when it is blank, so the fence's node reaches it. */
const LAST_LINE = "UnclosedFenceEnd";

const BACKTICK = 96;
const TILDE = 126;

/** A line that starts with a fence, at most 3 spaces in: one that can open or close a block. */
type FenceLine = { at: number; char: number; length: number; closes: boolean };

/** The fence lines from where a parse first asked to the end of the text. */
type Fences = {
  lines: FenceLine[];
  /** For each character, the longest closing fence at or after each line's index. */
  longest: Record<number, Int32Array>;
};

/** What each parse reads: its text, and once a fence asks, the fence lines in it. */
const parses = new WeakMap<object, { input: Input; fences?: Fences }>();

// Lines split at "\n" alone, as Lezer splits them: no `m` flag, whose ^ and $ take U+2028 too.
const FENCE_LINE = /(?:^|\n) {0,3}(`{3,}|~{3,})([^\n]*)/g;

function readFences(input: Input, from: number): Fences {
  const text = input.read(from, input.length);
  const lines: FenceLine[] = [];
  for (const match of text.matchAll(FENCE_LINE)) {
    const [whole, fence = "", rest = ""] = match;
    lines.push({
      at: from + match.index + (whole.startsWith("\n") ? 1 : 0),
      char: fence.charCodeAt(0),
      length: fence.length,
      closes: /^[ \t]*$/.test(rest),
    });
  }
  const longest: Record<number, Int32Array> = {};
  for (const char of [BACKTICK, TILDE]) {
    const after = new Int32Array(lines.length + 1);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      const own = line?.closes && line.char === char ? line.length : 0;
      after[i] = Math.max(after[i + 1] ?? 0, own);
    }
    longest[char] = after;
  }
  return { lines, longest };
}

/** The index of the first fence line after `pos`. */
function firstAfter(lines: FenceLine[], pos: number) {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((lines[mid]?.at ?? Infinity) > pos) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** Versions of the fence lines an unclosed fence held in recent parses, by their content. */
const versions = new Map<string, number>();
const KEPT_VERSIONS = 16;
let lastVersion = 0;

/**
 * A number for the fence lines from index `i` on, the same only for the same lines: the text an
 * unclosed fence holds is reused from an earlier parse only while they are unchanged, since which
 * fences close depends on them alone.
 */
function fencesVersion(lines: FenceLine[], i: number) {
  const key = lines
    .slice(i)
    .map((line) => `${line.char}:${line.length}:${+line.closes}`)
    .join();
  let version = versions.get(key);
  if (version === undefined) {
    // Lezer shifts it 4 bits into its own 32-bit context hash; one is never reused before wrapping.
    version = lastVersion = (lastVersion + 1) & 0x7ffffff;
    versions.set(key, version);
    for (const old of versions.keys()) {
      if (versions.size <= KEPT_VERSIONS) break;
      versions.delete(old);
    }
  }
  return version;
}

/** Where the fence that opens a code block on `line` ends, or -1 if none does: as CommonMark. */
function fenceEnd(line: Line) {
  const char = line.next;
  if (char !== BACKTICK && char !== TILDE) return -1;
  let end = line.pos + 1;
  while (end < line.text.length && line.text.charCodeAt(end) === char) end++;
  if (end < line.pos + 3) return -1;
  if (char === BACKTICK && line.text.includes("`", end)) return -1;
  return end;
}

/**
 * Where a fence on `cx`'s line is read as one the whole text after it can close: at the top
 * (`top`), or in the text an unclosed fence holds, which runs to the end too. A list item or quote
 * ends a fence earlier, which only parsing the lines after it tells.
 */
function level(cx: BlockContext) {
  if (cx.depth === 1) return "top";
  if (cx.depth === 2 && cx.parentType(1).name === UNCLOSED_FENCE) return "held";
  return null;
}

/**
 * Ends a fence none closes at its own line, so the text after it is read as Markdown rather than
 * as code to the end of the text: a fence typed above other text leaves its formatting alone
 * until Enter closes it. A closed fence, and one in a list item or quote, parse as CommonMark.
 *
 * The first such fence holds the rest of the text in one node, so an edit anywhere after it,
 * which may close it, reparses it; later ones, which only fence lines after them can close, are
 * one line each.
 */
export const UnclosedFence: MarkdownConfig = {
  defineNodes: [
    {
      name: UNCLOSED_FENCE,
      block: true,
      // A blank last line has no node of its own to end the fence's node on.
      composite: (cx, line) => {
        const parse = parses.get(cx);
        const end = cx.lineStart + line.text.length;
        if (parse && end === parse.input.length && /^[ \t]*$/.test(line.text)) {
          const at = cx.lineStart + line.pos;
          line.addMarker(cx.elt(LAST_LINE, at, at));
        }
        return true;
      },
    },
    LAST_LINE,
  ],
  parseBlock: [
    {
      name: UNCLOSED_FENCE,
      before: "FencedCode",
      parse: (cx, line) => {
        const parse = parses.get(cx);
        const end = fenceEnd(line);
        const where = level(cx);
        if (!parse || end < 0 || !where) return false;
        const lineEnd = cx.lineStart + line.text.length;
        parse.fences ??= readFences(parse.input, lineEnd);
        const { lines, longest } = parse.fences;
        const next = firstAfter(lines, lineEnd);
        const char = line.next;
        if ((longest[char]?.[next] ?? 0) >= end - line.pos) return false;

        const from = cx.lineStart + line.pos;
        const marks = [cx.elt("CodeMark", from, cx.lineStart + end)];
        const infoFrom = line.skipSpace(end);
        const infoTo = line.text.search(/[ \t]*$/);
        if (infoFrom < infoTo) {
          marks.push(cx.elt("CodeInfo", cx.lineStart + infoFrom, cx.lineStart + infoTo));
        }
        const fence = cx.elt("FencedCode", from, lineEnd, marks);
        if (where === "held") {
          cx.addElement(fence);
          cx.nextLine();
          return true;
        }
        cx.startComposite(UNCLOSED_FENCE, line.pos, fencesVersion(lines, next));
        cx.addElement(fence);
        line.moveBase(line.text.length);
        return null;
      },
    },
  ],
  // Lezer gives block parsers their line, not the text: each parse is kept for its fences to read.
  // Keyed by the parse this wrap is handed, which is the one block parsers get only while no
  // extension's wrap runs before it.
  wrap: (inner, input, _fragments, ranges) => {
    // Block positions are offsets into the parsed ranges; with one from 0 they are the text's.
    if (ranges.length === 1 && ranges[0]?.from === 0) parses.set(inner, { input });
    return parsedNoFurtherThanStopped(inner);
  },
};

type Parse = ReturnType<NonNullable<MarkdownConfig["wrap"]>>;

/**
 * `inner`, its `parsedPos` never past where it was stopped. Stopped, a Markdown parse reads the
 * line after the stop and ends without its nodes, the fence's end on a last blank line among
 * them, yet reports that line's start as parsed; CodeMirror takes a tree cut short there as
 * parsed to it, and at the text's end never parses that line again.
 */
function parsedNoFurtherThanStopped(inner: Parse): Parse {
  return {
    advance: () => inner.advance(),
    get parsedPos() {
      return Math.min(inner.parsedPos, inner.stoppedAt ?? Infinity);
    },
    stopAt: (pos) => void inner.stopAt(pos),
    get stoppedAt() {
      return inner.stoppedAt;
    },
  };
}
