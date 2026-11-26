import { defineLanguageFacet, Language } from "@codemirror/language";
import { Autolink, parser, Strikethrough } from "@lezer/markdown";
import { UnclosedFence } from "./unclosed-fence";

// CommonMark with ~~strikethrough~~ and bare links; a fence none closes ends at its own line.
// Not @codemirror/lang-markdown: docs/architecture/editor.md says why.
export const markdownSyntax = new Language(
  defineLanguageFacet(),
  parser.configure([Strikethrough, Autolink, UnclosedFence]),
  [],
  "markdown",
);
