import { defineLanguageFacet, Language } from "@codemirror/language";
import { Autolink, parseCode, parser, Strikethrough, TaskList } from "@lezer/markdown";
import { codeParser } from "./code-languages.ts";
import { PipedTable } from "./table-syntax.ts";
import { TaskHeading } from "./task-syntax.ts";
import { UnclosedFence } from "./unclosed-fence.ts";

// CommonMark with ~~strikethrough~~, bare links, `- [ ]` tasks (their headings too) and tables; a
// fence none closes ends at its own line; a code block's code is parsed as the language it names,
// once that has loaded.
// Not @codemirror/lang-markdown: docs/architecture/editor.md says why.
// UnclosedFence must be handed the block parse itself, which only the wrap Lezer runs first is:
// the last extension's, so it stays last.
export const markdownSyntax = new Language(
  defineLanguageFacet(),
  parser.configure([
    Strikethrough,
    Autolink,
    TaskList,
    TaskHeading,
    PipedTable,
    parseCode({ codeParser }),
    UnclosedFence,
  ]),
  [],
  "markdown",
);
