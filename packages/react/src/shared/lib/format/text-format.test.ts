import { fastestInTurn, HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { detectTextFormat } from "./text-format";

/**
 * How many times slower than plain lines hostile ones may be read: they measure 1 to about 12,
 * quadratic patterns held to short lines; one more nested repeat measures past 200.
 */
const HOSTILE_SLOWER_AT_MOST = 50;

const ext = (text: string) => detectTextFormat(text).ext;
const lines = (...l: string[]) => l.join("\n");

const JS = lines(
  'import { readFile } from "node:fs/promises";',
  'import path from "node:path";',
  "",
  "const root = process.cwd();",
  "",
  "export async function load(name) {",
  "  const file = path.join(root, name);",
  '  const text = await readFile(file, "utf8");',
  "  return text.split(/\\n/).map((line) => {",
  "    return line.trim();",
  "  });",
  "}",
  "",
  "export default load;",
);

const TS = lines(
  'import type { Request } from "express";',
  'import { z } from "zod";',
  "",
  "export interface User {",
  "  id: string;",
  "  name: string;",
  "  age?: number;",
  "}",
  "",
  "type Handler = (req: Request) => Promise<void>;",
  "",
  "export const handler: Handler = async (req) => {",
  "  const user = req.body as unknown;",
  "  console.log(user);",
  "};",
  "",
  "export function greet(user: User): string {",
  "  return `Hello ${user.name}`;",
  "}",
);

const TS_TYPES = lines(
  "export interface User {",
  "  id: string;",
  "  name: string;",
  "  tags: string[];",
  "}",
  "",
  "export interface Team {",
  "  size: number;",
  "  open: boolean;",
  "}",
);

const JSX = lines(
  'import { useState } from "react";',
  "",
  "export function Counter() {",
  "  const [count, setCount] = useState(0);",
  "  return (",
  '    <div className="counter">',
  "      <button onClick={() => setCount(count + 1)}>",
  "        Clicked {count} times",
  "      </button>",
  "    </div>",
  "  );",
  "}",
);

const TSX = lines(
  'import type { ReactNode } from "react";',
  "",
  "type Props = { title: string; children: ReactNode };",
  "",
  "export function Card({ title, children }: Props) {",
  "  const heading: string = title.trim();",
  "  return (",
  "    <section>",
  "      <h2>{heading}</h2>",
  "      {children}",
  "    </section>",
  "  );",
  "}",
);

const PYTHON = lines(
  "import os",
  "from pathlib import Path",
  "",
  "",
  "class Loader:",
  "    def __init__(self, root: str) -> None:",
  "        self.root = Path(root)",
  "",
  "    def load(self, name):",
  "        with open(self.root / name) as f:",
  "            return f.read()",
  "",
  "",
  'if __name__ == "__main__":',
  '    print(Loader(os.getcwd()).load("x.txt"))',
);

const CSS = lines(
  ":root {",
  "  --accent: #2563eb;",
  "}",
  "",
  "body {",
  "  margin: 0;",
  "  font-family: system-ui, sans-serif;",
  "}",
  "",
  ".card > h2 {",
  "  color: var(--accent);",
  "  padding: 4px 8px;",
  "}",
  "",
  "@media (max-width: 600px) {",
  "  .card { padding: 0; }",
  "}",
);

const SQL = lines(
  "CREATE TABLE users (",
  "  id uuid PRIMARY KEY,",
  "  name text NOT NULL",
  ");",
  "",
  "SELECT u.id, u.name",
  "FROM users u",
  "LEFT JOIN orders o ON o.user_id = u.id",
  "WHERE o.id IS NULL",
  "ORDER BY u.name;",
  "",
  "INSERT INTO users (id, name) VALUES ('1', 'A');",
);

const SHELL = lines(
  "set -euo pipefail",
  "",
  "ROOT=$(pwd)",
  "export NODE_ENV=production",
  "",
  'if [ -d "$ROOT/dist" ]; then',
  '  rm -rf "$ROOT/dist"',
  "fi",
  "",
  "pnpm install",
  "pnpm build",
  'echo "done"',
);

const GO = lines(
  "package main",
  "",
  "import (",
  '\t"fmt"',
  '\t"os"',
  ")",
  "",
  "type Server struct {",
  "\tAddr string",
  "}",
  "",
  "func main() {",
  "\tname := os.Args[1]",
  '\tfmt.Println("hello", name)',
  "}",
);

const RUST = lines(
  "use std::collections::HashMap;",
  "use std::fs;",
  "",
  "#[derive(Debug)]",
  "pub struct Config {",
  "    name: String,",
  "}",
  "",
  "fn main() {",
  "    let mut counts = HashMap::new();",
  '    let text = fs::read_to_string("in.txt").unwrap();',
  "    for word in text.split_whitespace() {",
  "        *counts.entry(word).or_insert(0) += 1;",
  "    }",
  "}",
);

const MARKDOWN = lines(
  "# Release notes",
  "",
  "Some intro text that explains the release.",
  "",
  "## Added",
  "",
  "- Paste large text as a file",
  "- Retry failed uploads",
  "",
  "See [the docs](https://example.com/docs) for more.",
  "",
  "```sh",
  "pnpm install",
  "```",
);

const PROSE = lines(
  "Dear team,",
  "",
  "Thanks for the meeting today. Here is a summary of what we agreed on, and what comes next.",
  "We will ship the new editor next week, after the review. Please send comments by Friday.",
  "",
  "Best regards,",
  "Sam",
);

const LOG = lines(
  "2026-11-19T07:20:56Z INFO  server started on :3000",
  "2026-11-19T07:20:57Z WARN  slow request GET /api/clips/abc took 1200ms",
  "2026-11-19T07:21:03Z ERROR upstream timeout after 30s",
  "2026-11-19T07:21:04Z INFO  retrying",
);

describe("detectTextFormat", () => {
  it.each([
    ["a JSON object", '{"a": 1, "b": [true, null]}', "json"],
    ["a JSON array, after whitespace", '\n  [1, 2, {"x": "y"}]\n', "json"],
    ["HTML", "<!DOCTYPE html>\n<html><body><p>Hi</p></body></html>", "html"],
    ["an HTML fragment rooted at <html>", "<html lang='en'><head></head></html>", "html"],
    ["SVG", '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', "svg"],
    ["SVG with an XML declaration", '<?xml version="1.0"?>\n<svg width="1"></svg>', "svg"],
    ["XML", '<?xml version="1.0"?>\n<feed><entry/></feed>', "xml"],
    ["a git diff", "diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b", "diff"],
    ["a unified diff", "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b", "diff"],
    ["a node script", "#!/usr/bin/env node\nconsole.log(1)", "js"],
    ["a python script", "#!/usr/bin/python3\nprint(1)", "py"],
    ["a bash script", "#!/bin/bash\necho hi", "sh"],
    [
      "a node script run through env -S",
      "#!/usr/bin/env -S node --no-warnings\nconsole.log(1)",
      "js",
    ],
    ["JavaScript", JS, "js"],
    ["TypeScript", TS, "ts"],
    ["TypeScript with only types", TS_TYPES, "ts"],
    ["JSX", JSX, "jsx"],
    ["TSX", TSX, "tsx"],
    ["Python", PYTHON, "py"],
    ["CSS", CSS, "css"],
    ["SQL", SQL, "sql"],
    ["a shell script without a shebang", SHELL, "sh"],
    ["Go", GO, "go"],
    ["Rust", RUST, "rs"],
    ["Markdown", MARKDOWN, "md"],
    ["CSV", 'name,age,city\nAn,30,Hanoi\nBinh,25,"Da Nang, VN"\nChi,41,Hue', "csv"],
    ["TSV", "name\tage\nAn\t30\nBinh\t25", "tsv"],
  ])("recognizes %s", (_case, text, expected) => {
    expect(ext(text)).toBe(expected);
  });

  it("calls only plain text and Markdown prose", () => {
    expect(detectTextFormat(MARKDOWN).prose).toBe(true);
    for (const code of [JSX, PYTHON, SQL, '{"a": 1}']) {
      expect(detectTextFormat(code).prose).toBeUndefined();
    }
  });

  it.each([
    ["prose", PROSE],
    ["a log", LOG],
    ["JSON that doesn't parse", '{"a": 1,'],
    ["one line of code", "const x = 1;"],
    ["empty text", ""],
    ["a fish script, which isn't sh", "#!/usr/bin/fish\necho hi"],
    ["lines with uneven commas", "a, b\nc\nd, e, f"],
    [
      "code as much of two languages",
      ["def a(x):", "def b(y):", "def c(z):", "select * from t", "select a", "select b"].join("\n"),
    ],
  ])("calls %s plain text", (_case, text) => {
    expect(detectTextFormat(text)).toEqual({ ext: "txt", mime: "text/plain", prose: true });
  });

  it("gives each format its MIME type", () => {
    expect(detectTextFormat(TS).mime).toBe("text/x-typescript");
    expect(detectTextFormat('{"a":1}').mime).toBe("application/json");
  });

  it("decides code by the start of a large text", () => {
    const large = `${JS}\n`.repeat(10_000);
    expect(large.length).toBeGreaterThan(1024 * 1024);
    expect(ext(large)).toBe("js");
  });

  it("parses large JSON whole", () => {
    const large = JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ i, name: `n${i}` })));
    expect(ext(large)).toBe("json");
    expect(ext(large.slice(0, -1))).toBe("txt");
  });

  // Sixteen comparisons of some 100 ms each: under the full suite's load they take seconds.
  it(
    "takes linear time on lines built to make patterns backtrack",
    { timeout: HEAVY_TEST_TIMEOUT_MS },
    () => {
      const spaces = " ".repeat(60_000);
      const hostile = [
        `const${spaces}x`,
        `=>${spaces}x`,
        "[".repeat(60_000),
        `a:${spaces};x`,
        `${"<".repeat(30_000)}${">".repeat(30_000)}`,
        `for ${" in ".repeat(20_000)}`,
        `function${spaces}!`,
        `if [ x ]${spaces}!`,
      ];
      // Not JSON, whose parse is linear but is not what this measures. Each line whole, past what
      // is matched; and cut short enough to be matched, filling the sample the heuristics read.
      const texts = (line: string) => [
        `notes\n${line}\n${line.slice(0, 299)}\n`,
        `notes\n${`${line.slice(0, 299)}\n`.repeat(200)}`,
      ];
      for (const line of hostile) {
        const plainTexts = texts("x".repeat(line.length));
        for (const [index, text] of texts(line).entries()) {
          // Compared with plain lines as long, read in turn, so a loaded machine slows both.
          const { ms, baselineMs } = fastestInTurn(
            () => detectTextFormat(text),
            () => detectTextFormat(plainTexts[index] ?? ""),
          );
          expect(ms, line.slice(0, 12)).toBeLessThan(HOSTILE_SLOWER_AT_MOST * baselineMs);
        }
      }
    },
  );
});
