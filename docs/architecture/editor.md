# Editor

This page is for a developer changing the clip page's editor. It says how formatted Markdown
is drawn, why the editor parses Markdown itself, how it works with live sync, and where it is
still rough.

The clip page's editor is CodeMirror 6, in `packages/react/src/shared/editor`. It is a separate
bundle (about 100 KB gzipped), so pages without an editor never load it. The home page's text box
is plain text for the same reason.

## Formatted text

Markdown shows formatted as you type, as in chat apps: `**bold**`, `*italic*`, `~~strike~~`,
`` `code` ``, code blocks, quotes, lists and links.

- **The text is never changed.** Formatting is display only: the markup hides wherever the caret
  isn't, and copying gives the text back exactly as typed.
- **Code blocks.** Enter after ` ``` ` or `~~~` makes a closed block. A closed block's fences
  always hide; Backspace at the start of its code does nothing until the code is gone, then
  removes the block. A fence that nothing closes stays text, and what follows keeps its
  formatting.
- **Links.** Ctrl-click (Cmd-click on a Mac) opens a link, as does the button that names its
  site while the caret is in it. A plain click places the caret. Only `http`, `https` and
  `mailto` links open, in a new tab with no opener and no referrer.
- **Raw view** shows every character instead. Each device remembers the choice per clip. Data
  and code (JSON, source files) open raw.

## Why not `@codemirror/lang-markdown`

The editor parses with the Lezer Markdown parser (CommonMark, strikethrough, bare links)
directly. Importing any of `@codemirror/lang-markdown` bundles its HTML, CSS and JavaScript
parsers and autocompletion, about 70 KB gzipped more. So the Enter and Backspace keys for lists
and code blocks are the editor's own.

## How it works

- **Decorations** style the syntax tree in view and hide the markup the selection isn't in.
- **Code blocks** come from a state field, because hiding a fence's whole line hides a line
  break. A closed block's fences are atomic: a transaction filter cancels an edit that would
  change them, and a caret moved onto a hidden fence goes past it. Their lines are styled only
  while in view, so a key in a long block restyles one screenful.
- **Gap lines.** Where a block leaves no line for the caret (above one that starts the text,
  between two), the editor draws a line's room, as other editors draw a gap cursor. A tap there,
  or an arrow key out of the block, adds the line.
- **Unclosed fences.** The parser ends a fence nothing closes at its own line
  (`unclosed-fence.ts`), so the text after it reads as Markdown, not code.

## Collaboration

The editor edits the clip's Yjs text through `y-codemirror.next`.

- A change from another device arrives as the ranges it changed, so the caret stays on the text
  around it.
- Undo (a `Y.UndoManager` per document) undoes only this device's edits, and does nothing while
  the text is read-only.
- When the document is replaced (a new seed, a lock, a revert), the editor binds to the new one
  at once, before React renders again, so no keystroke is applied to the old one.
- When a page is hidden and shown again (React's `<Activity>`, which Next.js hides pages in), the
  editor is rebuilt from the state it kept, keeping the selection and scroll position, and catches
  up with what changed meanwhile.

## Known rough edges

They change only how the text looks, never the text.

- **Code blocks that show their fences** (`code-block-drawing.ts`): a fence after a list or quote
  marker on the same line, and a text that starts with a block, show their fences while the caret is
  on them.
- **A fence typed in a list item or a quote** drops the formatting below it until it is closed
  (`unclosed-fence.ts`), the trade for parsing in linear time.
- **Large clips.** Each keystroke walks the syntax tree for code blocks, so a key costs more as
  the text grows. A text of thousands of fences parses in about the time the same lines take
  without them, which `unclosed-fence.test.ts` checks.
