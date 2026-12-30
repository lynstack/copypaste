# Editor

This page is for a developer changing the clip page's editor. It says how formatted Markdown
is drawn and written, why the editor parses Markdown itself, how it works with live sync, and
where it is still rough.

The clip page's editor is CodeMirror 6. Its Markdown parts (the syntax, the drawing, formats and
keys) are `@copypaste/markdown-editor`, which holds no framework, app or words, so it can be
published on its own later; its React component, live sync of its text and other devices' carets
are in `packages/react/src/shared/editor`. It is a separate bundle (about 100 KB gzipped), so
pages without an editor never load it. The home page's text box is plain text for the same
reason.

## Formatted text

Markdown shows formatted as you type, as in chat apps: `**bold**`, `*italic*`, `~~strike~~`,
`` `code` ``, headings, code blocks, quotes, lists, tasks, tables and links.

- **The text is never changed.** Formatting is display only, and copying gives the text back
  exactly as typed.
- **Markup shows where the caret is**, as in Obsidian's Live Preview (`revealed`): an element's
  markup shows while a caret or a selection touches it, either edge included, and hides
  otherwise. A span, a link or an escape's backslash shows by its own range, and shows the
  spans inside it with it; a heading's marker and a thematic break by their line; a task's
  `- [ ]` from the line's start to its `]`, and a bullet's marker by itself; a quote's `>` by
  itself and the space after it.
- **Drawn in place of their markup**: a bullet's marker as a dot, a thematic break (`---`) as a
  rule, a task's as a box. A bullet's and a quote's markers keep their room while hidden, so the
  text doesn't move as the caret reaches them.
- **Code blocks.** A closed block's fences hide unless the selection touches the block, from
  its opening fence's line to its closing one's; then the whole block shows as typed. A fence's line stays as the box's top or bottom
  edge, so the caret always has a line to reach it by. In the opening fence's place, the
  language it names (or an icon) is a button that copies the code and says for a moment whether
  it could, as the page's other copy buttons do, where Obsidian shows a notice. A language
  reads by its name for its name or an alias, in any case (`js`, `JS` read JavaScript), and as
  typed for a file extension (`py`) or a name none has, as in Obsidian; the code of a language
  it reads by name is highlighted (`languageLabel`, `codeParser`). A fence that nothing closes stays text,
  and what follows keeps its formatting.
- **Tables** always show as a grid, as in Obsidian's Live Preview: their pipes, the spaces that
  pad their cells and the delimiter row under the header are never drawn ([Tables](#tables)).
- **Headings** (`#` to `######`) show bold, levels 1 to 3 larger by level.
- **Tasks.** A task's `[ ]` or `[x]` shows as a box. Pressing it changes that one character, an
  edit like any other; a done task's text is struck through. A heading in one (`- [ ] # Item`)
  shows as a heading, as in Obsidian, where GFM keeps its `#` as text (`TaskHeading`).
- **Links.** A press on a link drawn with its syntax hidden opens it, as in Obsidian, and leaves
  the caret where it was (`linkClicks`). Where the link's syntax shows, a press places the caret,
  and Ctrl-click (Cmd-click on a Mac) opens it, as does the button that names its site while the
  caret is in it. Only `http`, `https` and `mailto` links open, in a new tab with no opener and
  no referrer.

## Modes

The text shows in one of three modes, Obsidian's views of a note (`VIEW_MODES`, `markdownMode`;
its Source mode and Reading view measured in Obsidian 1.15.1). One fact sets them apart, when an
element's syntax shows (`syntaxShown`, which `revealed` reads): where the selection touches it,
always, or never.

- **Live Preview** (`live`) is [Formatted text](#formatted-text), and what a clip opens in.
- **Source mode** (`source`) shows every character as typed, styled as its Markdown reads:
  headings large, bold bold, a link in its color, code blocks in their box with their fences. No
  dot, box, rule or grid is drawn in a marker's place, a quote has no bar, and a table is its
  lines, in a fixed-width font so its pipes line up. The keys of lists, quotes and pairs work as
  in Live Preview; a table is text, with no keys of its own, and is not formatted as it is
  edited. The toolbar and its shortcuts work the same.
- **Reading view** (`reading`) is Live Preview with no syntax ever shown, whatever is selected:
  what text no one can edit shows in. A read-only link's holder reads the clip in it, and so does
  an editor whose clip burned or ended. Its links open by a plain press.

The toolbar's choice of two views, Formatted and Source, turns Source mode on and off. A browser keeps one choice for every
clip, page and tab (`useEditMode`, `storedChoice`), Live Preview until it is chosen: a clip of
data or code opens formatted as any other.

## Formats

The toolbar's buttons write Markdown into the text, as typing it would. They are the buttons of
Obsidian's mobile toolbar that apply to a clip, in its order, on every screen, with a code
block's after them: undo and redo, a heading, bold, italic, strikethrough, inline code, a quote,
a link, the three kinds of list, a list item's indent and unindent, and a code block
(`FORMAT_COMMANDS` in `markdown-format.ts`, `EditorCommand`). A table's button comes last, which
Obsidian's toolbar has none of: it inserts a table, or with the caret in one opens the table's
menu ([Tables](#tables)). Below `xl`, where one row has no room for them, the last four (a
list item's indent and unindent, a code block, a table) move into a More menu at the formats'
end (`MoreFormats`). The toolbar takes one Tab stop,
its buttons reached by the arrow keys, Home and End (`Toolbar`). On a touch screen the buttons
sit in a row over the keyboard while the text holds focus, and the caret is kept above that row.
At the row's end, outside the buttons that scroll, one more puts the keyboard away: a phone with
no key for it has no other way back to the page's bottom bar.

Bold, italic and a link have Obsidian's shortcuts (`FORMAT_KEYS`); the formats Obsidian gives
none have a word processor's, and Ctrl-Alt-1 to 6 (Cmd-Option on a Mac) set a heading's level,
0 taking it off (`headingKey`). Obsidian's Ctrl-L for a task is left to the browser, whose
address bar it is.

Each works as Obsidian's command of the same name does (measured in Obsidian 1.15.1 and 1.16.2),
down to where the caret is left:

- **Bold, italic, strikethrough and inline code** (`toggleInline`):
  - At a caret on a word, a press wraps the word and keeps the caret in it; from the word's end
    the caret goes past the closing marks, to go on typing plain.
  - Away from words a press writes nothing: the format waits, its button pressed, for the text
    typed there next, or pasted in one line, and goes on it past the spaces it starts with
    (`pending-formats.ts`). Several can wait. A second press, a move of the caret or any other edit
    of this device's ends the wait. An IME's text can't have marks put around it as it is composed,
    so they go in as its composition starts; on Android, whose keyboards compose all text, an
    empty pair goes in at the press, and a second press removes it.
  - Chinese, Japanese, Thai, Lao, Khmer and Myanmar have no spaces between words, so a caret in
    their text is on no word, but inside one of another script or a number (`wordAt`).
  - A caret a span holds or touches removes the span's marks, whole, whatever they are (`__`
    as well as `**`). From the end of the span's text a shortcut steps out past the closing marks
    instead, as typing them would (`FORMAT_KEY_COMMANDS`); a button removes them there too.
  - A selection one span holds removes that span, whole. Any other selection gets the format,
    in one pair of marks with the spans it overlaps or touches, without the spaces at its ends.
    Each line of a selection is formatted on its own, after its list, quote or heading marker,
    as Markdown's spans end with a line's block.
  - With several selections, the format goes only where every one of them is in it; else each
    one not in it gets it.
- **A heading** is set to a level, 1 to 6, or removed (`setHeading`), after the line's quote and
  list markers (`- # Item`). The toolbar's button opens a menu of the levels, the selection's one checked,
  and focus goes back to the text once one is chosen. In the row over a touch screen's
  keyboard the levels show as buttons in the row's place instead: a menu would take focus
  from the text and close the keyboard.
- **Undo and redo** take back and make again this device's own edits, as their keys do.
  **Indent and unindent** do what Tab and Shift-Tab do in a list or a code block ([Keys](#keys)),
  where Obsidian indents any line.
- **An edit's button is disabled while it would do nothing**: undo and redo with nothing to take
  back or make again (`useHistory`), indent and unindent where the lines can't move
  (`lineShiftsAt`: outside lists and code, a list's first item, an item with no level to
  leave). It stays reachable by the keyboard, as a toolbar's buttons do, and a press on it
  keeps focus in the text, so a phone's keyboard stays open.
- **A bullet or a numbered list** removes the markers of lines all its own, else makes each
  other line an item of it, in place of another list's marker and of a task's box. **A quote**
  takes one `>` off lines all quoted, else quotes each line not quoted, blank ones too.
- **A task** (`toggleTask`) checks lines all tasks, or unchecks them where all are checked. Among
  other lines each changes on its own: a task loses its box, a list item gets one, and any
  other line becomes a task.
- **A link** makes a selection its text, with the caret where its address goes; at a caret it
  opens an empty link (`[]()`) with the caret on its text, and inside an empty link removes it.
- **A code block** fences the whole lines the main selection covers, opens an empty block on
  blank lines, and removes the fences of the block the selection is in.
- **Only markup changes.** The text between the marks stays as it was, so copying still gives
  back what was typed, and a format reaches other devices and the server as any edit does.
- **Code is formatted like any text**, as in Obsidian: a format's marks go into inline code or a
  code block as typed.
- **Pressed buttons** show the formats the main selection is in (`formatsAt`): an inline format
  whose span holds or touches the caret, or holds a selection's text; a link or a code block
  around it; and its first line's quote and list, read from the line's markup outside code
  blocks. The heading's button shows as on while that line is a heading (`headingAt`). They
  read the text's Markdown, not what is drawn, so the buttons and shortcuts work the same in
  Source mode.

## Keys

In Live Preview and Source mode, the keys work as Obsidian's do with its smart lists on
(`textKeys`, and with a table's `markdownKeys`):

- **Enter** in a list item, or on a line indented under it, starts the next item, with the same marker and an unchecked box
  after a task's; from the end of an item that has a list nested in it, that list's first
  item. In an empty item it moves the item out one level, or at the outermost level removes
  its marker, ending the list. In a quote it goes on quoting, and on an empty quoted line ends
  the quote. **Shift-Enter** starts a line of the same item, indented to its text.
- **Enter at the end of text typed in a format that waited for it** goes past the format's closing
  marks (`leaveFormat`), and again starts a line. In a table, Enter is the table's.
- **Tab** nests the list items the selection's lines start under the item before each, with
  what is nested in them, one tab a level; an item with none before it stays, so a list never
  skips a level. **Shift-Tab** moves them out one level. In a code block they indent the
  selection's lines and take the indent off.
- **Tab elsewhere moves focus**, as on any page, where Obsidian, an app, indents the line: a
  keyboard user must be able to leave the text. Where Tab indents, Escape then Tab moves focus
  (CodeMirror's tab focus mode).
- **Ordered lists stay numbered** (`keepListsNumbered`): an edit in an ordered list numbers its
  items on from its first, whatever that number is. Only this device's own edits do, and only
  in the lists they reach, so two devices never renumber against each other, and a list no
  one touches keeps the numbers it was pasted with. Numbers in code blocks are left alone.
- **Typing closes what it opens** (`autoPair`), as Obsidian's auto-pairing does (measured in
  1.15.1 and 1.16.2), in code as in text:
  - A bracket (`(`, `[`, `{`) gets its closing one before a space, a line's end, a closing
    bracket, a quote, `:`, `;` or `>`.
  - A quote (`"`, `'`), `*`, `_` or a backtick gets a second one before a space or a line's end,
    unless a word or the same character comes before it: an apostrophe stays one, and `**`
    typed twice is bold's marks. A list typed with `*` so ends in a stray `*`, as in Obsidian.
  - A third backtick makes a fence and closes it on the next line, which starts as the caret's
    line goes on (a quote's `>`, an item's indent), wherever on the line it is typed.
  - Any of these, `~` or `=` typed over a selection wraps it.
  - Typing a closing character steps over the one typing put in, until the caret leaves its
    line, without writing to the text; one that was there already gets another before it.
  - Text of a script with no spaces between words reads as a space on either side.
  - Nothing closes while an IME composes.
- **Backspace** between a character and its closing one deletes both, whoever typed them.
  Elsewhere it deletes one character, a list marker's space too.
- **A paste stays in its block** (`pasteInBlocks`): in a quote, each line pasted gets the quote's
  markers; right after a list item's marker, a list pasted goes on with that item, its first
  marker left out. Code keeps what is pasted in it, but for the markers of a quote it is in.

## Tables

A table is edited in its cells, as in Obsidian's table editor (measured in Obsidian 1.15.1 and
1.16.2). Obsidian draws a table as a widget with an editor of its own in each cell;
here the table stays lines of the one text, drawn as a grid (`tableDrawing`), so live sync, undo,
other devices' carets and an IME work in a cell as anywhere else.

- **Read as Obsidian reads it** (`PipedTable`): a header, a delimiter row of as many columns, and
  the lines under them that have a pipe. A line with none ends the table, where GFM makes it one
  more row.
- **Drawn.** Each row is a grid of the same columns, each as wide as its longest text weighs
  among the others, so the rows line up without sharing an element. A column's text lines up as
  its delimiter row says. The cell the selection is in shows its text as typed, markup and all;
  the others show theirs formatted.
- **The caret stays in the cells' text** (`caretInCells`). A key that moves it off the end of a
  cell's text takes it to the next cell's, and past a row's last to the next row's; a click
  beside a cell's text lands in that text. An empty cell has one place for it.
- **Edits stay in the cells** (`keepCells`). Deleting or typing over a selection across cells
  takes their text and leaves the pipes, the delimiter row and the rows' lines; a selection of
  whole rows deletes them. Text typed or pasted into a cell has its line breaks made spaces and
  its pipes escaped (`\|`).
- **Cells are pasted as cells** (`pastedInCells`): those copied from a spreadsheet, a web page or a
  Markdown table go each in a cell, in place of its text, from the caret's on, with the rows and
  columns the table lacks added. Tabs, pipes or the clipboard's HTML tell them from text. Pasted
  over a selection across cells, any text fills the block between the selection's two ends,
  repeated where the block holds it a whole number of times. Outside a table, cells are pasted as
  the plain text they were copied with, where Obsidian makes a table of them.
- **The table is written formatted** (`keepTablesFormatted`): after an edit of this device's in a
  table, each cell's text sits after one space and is padded to its column's width, and the
  delimiter row's dashes are as wide as their columns. Obsidian formats a table when the caret
  enters it; here placing a caret never writes to the clip. Another device's edit, an undo and an
  IME's composition format nothing.
- **Keys** (`tableKeys`):
  - Tab selects the next cell's text, and past the last cell adds a row; Shift-Tab selects the
    text of the cell before.
  - Enter goes to the cell below, and under the last row adds a row; Shift-Enter writes a line
    break as a cell holds one, `<br>`.
  - Up and Down move between rows in the caret's column, and through the lines a cell's text
    wraps onto, then out of the table past its first or last row.
  - Ctrl-A (Cmd-A on a Mac) selects the cell's text. Backspace at the start of a cell's text and
    Delete at its end do nothing.
  - Backspace at the start of the line under a table selects the table, whole, and again
    deletes it.
- **Typing a table by hand.** The delimiter row shows as typed while the caret is on it, and
  Enter there adds the first row under it.
- **Commands** (`TABLE_COMMANDS`, `tableCommand`), those of Obsidian's menu on a cell: add a row
  above or below; move, duplicate or delete the row; add a column to the left or right; move,
  align, duplicate or delete the column, or reset its alignment; sort the rows under the header
  by the column, A to Z or Z to A, numbers by their value. A command with nothing to do is
  disabled (`tableCommandsAt`): the header stays the first row, and a table keeps one column.
  Each writes only the lines it changes.
- **The menu** opens on a right click or a long press in a cell, on the keyboard's menu key with
  the caret in one (`tableMenu`), and from the toolbar's table button, which is how a screen
  with neither reaches it. It takes the place of the browser's own menu in a cell.
- **Where it differs from Obsidian**: no handles to drag a row or a column by, and no buttons
  that add one on hover (the menu and the keys do both); a selection can run across cells, where
  Obsidian's stays in one; a table in a quote loses the quote's bar.

## The page scrolls the text

The editor is as tall as its text, with room to type in while it is short (`EDITOR_MIN_HEIGHT`),
and the page scrolls it, as it scrolls a document: a text in a box of its own scrolls inside a
page that scrolls too, which on a phone is two scrolls under one finger.

- **What must stay in reach sticks to the screen** while a long text scrolls: the card's toolbar
  at the top (`TEXT_TOOLBAR`), and at the bottom the line with the text's size and the save's
  state (`textDock`), over the bottom bar where there is one, with who else is typing floating
  above it.
- **The caret stays between them** (`covers`, CodeMirror's `scrollMargins`): a caret that moves
  under the toolbar, the line or the row over a keyboard scrolls the page until it shows.
- **A reader keeps their place** (`steadyScroll`). When another device changes the text above
  what is on screen, the page scrolls by as much as that text grew or shrank. CodeMirror does
  this for an editor that holds focus; for one that doesn't it leaves the page alone, so the
  editor does it there.

## Why not `@codemirror/lang-markdown`

The editor parses with the Lezer Markdown parser (CommonMark, strikethrough, bare links, tasks,
tables) directly. Importing any of `@codemirror/lang-markdown` bundles its HTML, CSS and JavaScript
parsers and autocompletion, about 70 KB gzipped more. So the keys for lists and quotes are the
editor's own.

A code block's code is parsed as the language it names, from `@codemirror/language-data`: only its
list of languages is in the editor's bundle, and each language's parser loads with the first
block that names it. Until then the code shows plain.

## How it works

- **Decorations** style the syntax tree in view and hide the markup the selection doesn't reveal.
- **Code blocks** are drawn by a view plugin: their lines styled as a box, their fences' text
  hidden.
- **Tables** are drawn by a view plugin too: each row's line made a grid, the text between its
  cells hidden. A cell's box holds the hidden text after it too, so a caret at the end of the
  cell's text, where the hidden text starts, has its place in the cell. What keeps a table whole as it is
  edited are transaction filters, which see every edit of this device's before it is applied.
- **Words.** The editor's own words (its copy button's) are each an `EditorPhrase`, which
  CodeMirror's `EditorState.phrases` gives in the reader's language from the catalogs. Only lines in view are styled, so a key in a long block restyles one screenful.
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
  editor is rebuilt from the state it kept, keeping the selection and the place the page was
  scrolled to, and catches up with what changed meanwhile.

## Known rough edges

They change only how the text looks, never the text.

- **A fence typed in a list item or a quote** drops the formatting below it until it is closed
  (`unclosed-fence.ts`), the trade for parsing in linear time.
- **Large clips.** Each keystroke walks the syntax tree for code blocks, so a key costs more as
  the text grows. A text of thousands of fences parses in about the time the same lines take
  without them, which `unclosed-fence.test.ts` checks.
