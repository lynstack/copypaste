/**
 * A file type for text: its extension and MIME type; `prose` when it is written words, not data or
 * code.
 */
export type TextFormat = { ext: string; mime: string; prose?: true };

const PLAIN: TextFormat = { ext: "txt", mime: "text/plain", prose: true };
const FORMATS = {
  json: { ext: "json", mime: "application/json" },
  html: { ext: "html", mime: "text/html" },
  svg: { ext: "svg", mime: "image/svg+xml" },
  xml: { ext: "xml", mime: "text/xml" },
  diff: { ext: "diff", mime: "text/x-diff" },
  csv: { ext: "csv", mime: "text/csv" },
  tsv: { ext: "tsv", mime: "text/tab-separated-values" },
  ts: { ext: "ts", mime: "text/x-typescript" },
  tsx: { ext: "tsx", mime: "text/x-typescript" },
  js: { ext: "js", mime: "text/javascript" },
  jsx: { ext: "jsx", mime: "text/javascript" },
  py: { ext: "py", mime: "text/x-python" },
  sh: { ext: "sh", mime: "text/x-shellscript" },
  css: { ext: "css", mime: "text/css" },
  sql: { ext: "sql", mime: "text/x-sql" },
  go: { ext: "go", mime: "text/x-go" },
  rs: { ext: "rs", mime: "text/x-rust" },
  md: { ext: "md", mime: "text/markdown", prose: true },
} satisfies Record<string, TextFormat>;

type FormatName = keyof typeof FORMATS;

/** Heuristics read the start of the text only; JSON is parsed whole. */
const SAMPLE_CHARS = 64 * 1024;
const SAMPLE_LINES = 400;

/**
 * The format of `text`, from its content: JSON that parses, markup and diffs by how they start,
 * code by how many lines look like a language. Plain text unless one format is clear.
 */
export function detectTextFormat(text: string): TextFormat {
  const trimmed = text.trimStart();
  const name = byParsing(trimmed) ?? byOpening(trimmed) ?? byLines(trimmed);
  return name ? FORMATS[name] : PLAIN;
}

function byParsing(text: string): FormatName | null {
  if (!text.startsWith("{") && !text.startsWith("[")) return null;
  try {
    JSON.parse(text);
    return "json";
  } catch {
    return null;
  }
}

function byOpening(text: string): FormatName | null {
  const head = text.slice(0, 1024).toLowerCase();
  const shebang =
    /^#!\s*(?:\S*\/)?(?:env\s+(?:-\S+\s+)*)?(node|deno|bun|python[\d.]*|bash|sh|zsh)\b/.exec(head);
  if (shebang?.[1]) {
    const interpreter = shebang[1];
    if (interpreter.startsWith("python")) return "py";
    return ["node", "deno", "bun"].includes(interpreter) ? "js" : "sh";
  }
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return "html";
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  if (head.startsWith("<?xml")) return "xml";
  if (head.startsWith("diff --git ") || /^--- .*\n\+\+\+ .*\n@@ /.test(head)) return "diff";
  return null;
}

/** Lines only TypeScript has; JavaScript-like code with a few of them is TypeScript. */
const TYPESCRIPT_MARKS = [
  /^\s*(export\s+)?(declare\s+)?(interface|type)\s+\w+(<.+>)?\s*(=|\{|extends)/,
  /^\s*import\s+type\s/,
  /^\s*(export\s+)?(const\s+)?enum\s+\w+\s*\{/,
  /[\w)\]]\s*:\s*(string|number|boolean|unknown|any|void|never|bigint)(\[\])?\s*[,;)=|{]/,
  /\bas\s+(const|string|number|unknown|any)\b/,
  /^\s*(private|public|protected|readonly)\s+\w+/,
];

/** Lines that mark a language, and how many marked lines make it clear. */
const LANGUAGES: { name: FormatName; marks: RegExp[] }[] = [
  {
    name: "js",
    marks: [
      /^\s*import\s.+\sfrom\s+["'][^"']+["'];?\s*$/,
      /^\s*import\s+["'][^"']+["'];?\s*$/,
      /^\s*export\s+(default\s|const\s|let\s|function\s|class\s|async\s|\{)/,
      /^\s*(const|let|var)\s+[\w${[][^=]*=/,
      /^\s*(async\s+)?function\b\s*(\*\s*)?([\w$]+\s*)?\(/,
      /=>\s*[{(]?$/,
      /\brequire\(["'][^"']+["']\)/,
      /^\s*module\.exports\b/,
      /^\s*console\.\w+\(/,
      ...TYPESCRIPT_MARKS,
    ],
  },
  {
    name: "py",
    marks: [
      /^\s*(async\s+)?def\s+\w+\s*\(.*\)\s*(->\s*.+)?:\s*(#.*)?$/,
      /^\s*class\s+\w+(\(.*\))?:\s*(#.*)?$/,
      /^\s*from\s+[\w.]+\s+import\s+\S/,
      /^\s*import\s+[\w.]+(\s+as\s+\w+)?(\s*,\s*[\w.]+(\s+as\s+\w+)?)*\s*$/,
      /^\s*(elif\s.+|else|try|except(\s.+)?|finally|with\s.+|for\s.+\sin\s.+|while\s.+):\s*(#.*)?$/,
      /^\s*if\s+__name__\s*==\s*["']__main__["']\s*:/,
      /^\s*@\w+(\.\w+)*(\(.*\))?\s*$/,
    ],
  },
  {
    name: "css",
    marks: [
      /^[.#:@*\w[\]="'\-\s>+~,()]+\{$/,
      // Not a TypeScript member such as `id: string;`.
      /^\s*-{0,2}[a-z][a-z-]*\s*:(?!\s*(string|number|boolean|unknown|any|void|never|bigint|null|undefined)\b)\s*[^;{}\s][^;{}]*;$/,
      /^\s*@(media|import|font-face|keyframes|supports|layer)\b/,
    ],
  },
  {
    name: "sql",
    marks: [
      /^\s*(select\s.+|select|insert\s+into\s.+|update\s+\w+\s+set\b.*|delete\s+from\s.+)$/i,
      /^\s*(create|alter|drop)\s+(table|index|view|function|trigger|schema|or\s+replace)\b/i,
      /^\s*(from|where|join|left\s+join|inner\s+join|group\s+by|order\s+by|having|limit)\s.+/i,
      /^\s*(begin|commit|rollback);\s*$/i,
    ],
  },
  {
    name: "sh",
    marks: [
      /^\s*(export\s+)?[A-Z_][A-Z0-9_]*=\S*\s*$/,
      /^\s*if\s+\[\[?\s.+\]\]?\s*(;\s*)?(then)?$/,
      /^\s*(fi|then|do|done|esac)\s*$/,
      /^\s*(echo|cd|mkdir|rm|cp|mv|chmod|sudo|apt(-get)?|brew|npm|pnpm|curl|git)\s/,
      /^\s*set\s+-[euxo]+/,
    ],
  },
  {
    name: "go",
    marks: [
      /^package\s+\w+\s*$/,
      /^\s*func\s+(\(.*\)\s*)?\w+\s*\(/,
      /^\s*import\s+\($/,
      /\s:=\s/,
      /^\s*type\s+\w+\s+(struct|interface)\s*\{/,
    ],
  },
  {
    name: "rs",
    marks: [
      /^\s*(pub(\(\w+\))?\s+)?(async\s+)?fn\s+\w+\s*[<(]/,
      /^\s*use\s+[\w:]+(::\{.*\})?;\s*$/,
      /^\s*let\s+mut\s/,
      /^\s*(pub\s+)?(struct|enum|trait|impl|mod)\s+\w+/,
      /^\s*#\[\w+/,
    ],
  },
  {
    name: "md",
    marks: [
      /^#{1,6}\s+\S/,
      /^\s*```/,
      /^\s*([-*+]|\d+\.)\s+\S/,
      /\[[^[\]]+\]\([^()\s]+\)/,
      /^\s*>\s/,
    ],
  },
];

/** Lines of JSX markup in JavaScript or TypeScript. */
const JSX_MARKS = [
  /^\s*<\/?[A-Za-z][\w.]*(\s[^<>]*)?\/?>\s*$/,
  /^\s*<[A-Za-z][\w.]*\s*$/,
  /^\s*\/>\s*$/,
];

/** Longer lines aren't matched: patterns stay fast, and code lines are rarely this long. */
const MAX_MARKED_LINE_CHARS = 300;

const MIN_MARKED_LINES = 3;
/** Share of sampled lines that must look like the language. */
const MIN_MARKED_SHARE = 0.1;

function byLines(text: string): FormatName | null {
  const lines = text
    .slice(0, SAMPLE_CHARS)
    .split(/\r?\n/)
    .slice(0, SAMPLE_LINES)
    // The sample may end in the middle of a line.
    .slice(0, text.length > SAMPLE_CHARS ? -1 : undefined)
    .map((line) => line.trimEnd())
    .filter((line) => line !== "");
  if (lines.length === 0) return null;

  const table = tableFormat(lines);
  if (table) return table;

  const short = lines.filter((line) => line.length <= MAX_MARKED_LINE_CHARS);
  const count = (marks: RegExp[]) =>
    short.filter((line) => marks.some((mark) => mark.test(line))).length;
  const scores = LANGUAGES.map(({ name, marks }) => ({ name, score: count(marks) })).sort(
    (a, b) => b.score - a.score,
  );
  const [best, next] = scores;
  if (!best || best.score < Math.max(MIN_MARKED_LINES, lines.length * MIN_MARKED_SHARE)) {
    return null;
  }
  // Two languages about as likely: say neither.
  if (next && next.score > best.score * 0.8) return null;
  if (best.name !== "js") return best.name;
  const typed = count(TYPESCRIPT_MARKS) >= 2;
  const jsx = count(JSX_MARKS) >= 2;
  if (typed) return jsx ? "tsx" : "ts";
  return jsx ? "jsx" : "js";
}

/** CSV or TSV: every line has the same number of separators, outside quotes. */
function tableFormat(lines: string[]): FormatName | null {
  if (lines.length < 3) return null;
  for (const [name, separator] of [
    ["tsv", "\t"],
    ["csv", ","],
  ] as const) {
    const first = separatorCount(lines[0] ?? "", separator);
    if (first > 0 && lines.every((line) => separatorCount(line, separator) === first)) return name;
  }
  return null;
}

function separatorCount(line: string, separator: string): number {
  let count = 0;
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === separator && !quoted) count++;
  }
  return count;
}
