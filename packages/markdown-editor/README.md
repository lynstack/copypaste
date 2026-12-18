# @copypaste/markdown-editor

A Markdown editor for CodeMirror 6 that works as Obsidian's Live Preview: the text stays the
Markdown typed, drawn formatted, with an element's markup shown while the caret or a selection
touches it. It holds no framework, no app and no words of its own, so it can be published on its
own later.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { formattedMarkdown } from "@copypaste/markdown-editor/live-preview";
import { markdownSyntax } from "@copypaste/markdown-editor/syntax";

new EditorView({
  parent,
  state: EditorState.create({ doc, extensions: [markdownSyntax, formattedMarkdown] }),
});
```

The extensions draw with `cm-md-*` classes; the app styles them.

## Exports

| Path            | Holds                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/syntax`       | The Markdown language: CommonMark with strikethrough, bare links, tasks and tables                                |
| `/live-preview` | `formattedMarkdown`: styles, markup shown where the selection reveals it, boxes, tables as grids                  |
| `/format`       | The formats and a heading's levels, their commands, what the selection is in                                      |
| `/format-keys`  | Each format's and heading level's shortcut, and the keymap that runs them                                         |
| `/keys`         | Enter and Tab in lists, quotes and code (also as commands), numbered lists, pairs closed as typed, a table's keys |
| `/links`        | The link at a position, and opening it safely                                                                     |
| `/tables`       | A table's commands on its rows and columns, the menu that asks for them, inserting a table                        |
