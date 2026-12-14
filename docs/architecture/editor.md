# Editor

This page is for a developer changing the clip page's editor. It says how formatted Markdown
is drawn and written, why the editor parses Markdown itself, how it works with live sync, and
where it is still rough.

The clip page's editor is CodeMirror 6, in `packages/react/src/shared/editor`. It is a separate
bundle (about 100 KB gzipped), so pages without an editor never load it. The home page's text box
is plain text for the same reason.

## Formatted text

Markdown shows formatted as you type, as in chat apps: `**bold**`, `*italic*`, `~~strike~~`,
`` `code` ``, headings, code blocks, quotes, lists, tasks and links.

- **The text is never changed.** Formatting is display only: the markup hides wherever the caret
  isn't, and copying gives the text back exactly as typed.
- **Code blocks.** Enter after ` ``` ` or `~~~` makes a closed block. A closed block's fences
  always hide; Backspace at the start of its code does nothing until the code is gone, then
  removes the block. A fence that nothing closes stays text, and what follows keeps its
  formatting.
- **Headings** (`#` to `######`) show bold, levels 1 to 3 larger by level; their marker hides
  off the caret's line.
- **Tasks.** A task's `[ ]` or `[x]` shows as a box. Pressing it changes that one character, an
  edit like any other; a done task's text is struck through.
- **Links.** Ctrl-click (Cmd-click on a Mac) opens a link, as does the button that names its
  site while the caret is in it. A plain click places the caret. Only `http`, `https` and
  `mailto` links open, in a new tab with no opener and no referrer.
- **Raw view** shows every character instead. Each device remembers the choice per clip. Data
  and code (JSON, source files) open raw.

## Formats

The toolbar's buttons and their shortcuts (`FORMAT_KEYS`) write Markdown into the text, as typing
it would: bold, italic, strikethrough, inline code, a heading, a quote, the three kinds of list, a
link and a code block (`FORMAT_COMMANDS` in `markdown-format.ts`). The toolbar takes one Tab
stop, its buttons reached by the arrow keys, Home and End (`Toolbar`). On a touch screen the
buttons sit in a row over the keyboard while the text holds focus, and the caret is kept above
that row.

- **Bold, italic, strikethrough and inline code toggle as in a word processor**
  (`toggleInline`):
  - At a caret inside a span's marks, a press steps out past them, so what is typed next is
    plain; just outside them, back in. On a word inside a span it takes the format off that
    word alone, splitting the span; on another word it wraps the word. Away from words it opens
    an empty pair, and a second press removes it.
  - A selection all in the format loses it, splitting the spans it is part of; any other
    selection gets it, merging the spans it overlaps. Each line of a selection is formatted on
    its own, after its list, quote or heading marker, as Markdown's spans end with a line's
    block.
- **Line formats and links toggle too.** A heading steps through levels 1 to 3, then back to
  text. A list turns lines of another kind into its own, and removes the markers of lines all of
  its kind; a quote does the same. A link wraps the selection, or takes an address the selection
  or caret is on as its target, and a press inside a link removes it. A code block fences the
  lines the main selection covers, or removes the fences of the block it is in.
- **Only markup changes.** The text between the marks stays as it was, so copying still gives
  back what was typed, and a format reaches other devices and the server as any edit does.
  Removing a link keeps its text and drops its address.
- **Code stays code.** No format writes markup into code (`unavailableAt`). In a code block,
  its fences included, every button but the code block's is disabled, and that one removes a
  fenced block's fences. A selection whose lines are partly code formats only its other lines,
  and can't become a link or a code block. In inline code, the inline formats and a link are
  disabled. A disabled button reads as such (`aria-disabled`) and keeps its focus, and its
  shortcut does nothing.
- **Pressed buttons** show the formats what is typed at the caret, or all of the selection's
  text, is in (`formatsAt`), read from the syntax tree and, for a line's formats outside code
  blocks, from the line's markup. Raw text is parsed too,
  without drawing it, so the buttons and shortcuts work there as well.

## Why not `@codemirror/lang-markdown`

The editor parses with the Lezer Markdown parser (CommonMark, strikethrough, bare links, tasks)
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
