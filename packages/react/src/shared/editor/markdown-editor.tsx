"use client";

import { defaultKeymap, insertNewlineKeepIndent } from "@codemirror/commands";
import { Compartment, EditorState, type TransactionSpec } from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder as placeholderText,
  type Command,
  type ViewUpdate,
} from "@codemirror/view";
import {
  formatStateAt,
  formatStateChanged,
  NO_FORMATS,
  type Format,
  type FormatState,
} from "@copypaste/markdown-editor/format";
import { formatKeys } from "@copypaste/markdown-editor/format-keys";
import { markdownMode, type ViewMode } from "@copypaste/markdown-editor/modes";
import type { EditorPhrase } from "@copypaste/markdown-editor/phrases";
import { markdownSyntax } from "@copypaste/markdown-editor/syntax";
import { TABLE_COMMANDS, tableMenu, type MenuPoint } from "@copypaste/markdown-editor/tables";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { yCollab, ySyncAnnotation, ySyncFacet } from "y-codemirror.next";
import type * as Y from "yjs";
import { useMessages } from "#/shared/i18n";
import { changeBetween } from "#/shared/lib";
import { runCommand, type EditorCommand } from "./editor-commands";
import { editorTheme } from "./editor-theme";
import { keepReadOnlyHistory, undoKeys } from "./read-only-history";
import {
  remoteCursors as remoteCursorsField,
  setRemoteCursors,
  type LocalSelection,
  type RemoteCursor,
} from "./remote-cursors";
import { steadyScroll } from "./steady-scroll";
import { storableInput } from "./storable-input";

/** Enter that copies the line's indent as typed; unlike CodeMirror's, it checks read-only. */
const newLineKeepingIndent: Command = (view) =>
  !view.state.readOnly && insertNewlineKeepIndent(view);

/**
 * The text an editor shows and edits, shared with whatever else changes it, and the undo history
 * of this editor's own edits in it.
 */
export type EditorText = { text: Y.Text; undoManager: Y.UndoManager };

/**
 * Where an editor finds its text, which another can replace: the editor binds to the new one as
 * soon as `subscribe`'s listener runs, so nothing typed goes into a text already replaced.
 */
export type TextSource = {
  get: () => EditorText;
  /** Calls `onReplaced` each time the text is replaced; returns how to stop. */
  subscribe: (onReplaced: () => void) => () => void;
};

const NO_CURSORS: readonly RemoteCursor[] = [];

/** How much of the window's top and bottom is covered by what is drawn over the text, in px. */
export type Covers = { top: number; bottom: number };
const NO_COVERS: Covers = { top: 0, bottom: 0 };

const sync = new Compartment();
const formatting = new Compartment();
const editable = new Compartment();
const labels = new Compartment();

type Config = {
  mode: ViewMode;
  readOnly: boolean;
  label: string;
  placeholder: string;
  /** The editor's own words, in the reader's language. */
  phrases: Record<EditorPhrase, string>;
};

/** What a hidden editor keeps for when it is shown again: text, selection and scroll. */
type Kept = { state: EditorState; scroll: ReturnType<EditorView["scrollSnapshot"]> };

const formattingFor = (mode: ViewMode) => [markdownSyntax, markdownMode(mode)];
const editableFor = (readOnly: boolean) => EditorState.readOnly.of(readOnly);
const labelsFor = ({ readOnly, label, placeholder, phrases }: Config) => [
  EditorState.phrases.of(phrases),
  EditorView.contentAttributes.of({
    "aria-label": label,
    // Focusable to select and copy, as a read-only textarea is, but with no on-screen keyboard.
    ...(readOnly ? { "aria-readonly": "true", inputmode: "none" } : {}),
  }),
  placeholder ? placeholderText(placeholder) : [],
];
const reconfigure = (config: Config) => [
  formatting.reconfigure(formattingFor(config.mode)),
  editable.reconfigure(editableFor(config.readOnly)),
  labels.reconfigure(labelsFor(config)),
];

const syncFor = ({ text, undoManager }: EditorText) => yCollab(text, null, { undoManager });

const sameSet = (a: ReadonlySet<Format>, b: ReadonlySet<Format>) =>
  a.size === b.size && [...a].every((format) => b.has(format));
const sameTable = (a: FormatState["table"], b: FormatState["table"]) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.align === b.align &&
    TABLE_COMMANDS.every((command) => a.can[command] === b.can[command]));
const sameFormats = (a: FormatState, b: FormatState) =>
  a.heading === b.heading &&
  sameTable(a.table, b.table) &&
  a.canIndent === b.canIndent &&
  a.canOutdent === b.canOutdent &&
  sameSet(a.pressed, b.pressed);

/** Shows `value` as a change from the current text, so the selection maps through it. */
function showText(view: EditorView, value: string, spec: TransactionSpec = {}) {
  const current = view.state.doc.toString();
  if (current === value) return;
  view.dispatch({ ...spec, changes: changeBetween(current, value) });
}

/**
 * Binds the view to `bound`, showing its text: the text changes made to it while the view was
 * hidden, or a text the view wasn't bound to.
 */
function bind(view: EditorView, bound: EditorText) {
  const current = view.state.facet(ySyncFacet);
  // A diff the sync plugin knows as its own, so it isn't written back into the text.
  if (current?.ytext === bound.text) {
    showText(view, bound.text.toString(), { annotations: ySyncAnnotation.of(current) });
    return;
  }
  // The sync plugin reads its text once, when it is made: a new text needs a new plugin.
  view.dispatch({ effects: sync.reconfigure([]) });
  showText(view, bound.text.toString());
  view.dispatch({ effects: sync.reconfigure(syncFor(bound)) });
}

/**
 * A plain-text editor, as tall as its text, which the page scrolls. It shows Markdown in `mode`,
 * as `@copypaste/markdown-editor` draws it: formatted as it is typed, the syntax shown where the
 * selection touches it (`live`); as typed (`source`); or formatted with no syntax, for text that
 * is `readOnly` (`reading`). It edits `text`, which other devices may change as it is typed;
 * undo undoes only this editor's edits.
 */
export function MarkdownEditor({
  text,
  mode,
  readOnly,
  label,
  placeholder,
  onPaste,
  onContentElement,
  remoteCursors = NO_CURSORS,
  onSelection,
  onFormats,
  onCommands,
  onTableMenu,
  covers,
  className,
}: {
  text: TextSource;
  mode: ViewMode;
  readOnly: boolean;
  label: string;
  placeholder: string;
  /** Runs before the editor pastes; returns true when it took the paste itself. */
  onPaste?: (event: ClipboardEvent, selection: readonly [number, number]) => boolean;
  /** The element that takes focus and the keyboard, while the editor is mounted; null after. */
  onContentElement?: (el: HTMLElement | null) => void;
  /** The other devices' carets and selections to show. */
  remoteCursors?: readonly RemoteCursor[];
  /** This editor's selection whenever it is set while focused; null when focus leaves. */
  onSelection?: (selection: LocalSelection | null) => void;
  /**
   * The formats the selection is in, its heading's level and whether its lines can be indented
   * or unindented, whenever one changes.
   */
  onFormats?: (formats: FormatState) => void;
  /**
   * How to run a toolbar's command on the selection, focusing the editor, while the editor is
   * mounted; null after.
   */
  onCommands?: (run: ((command: EditorCommand) => void) | null) => void;
  /**
   * Where a menu of the table the caret is in was asked for, in place of the browser's own: by a
   * right click or a long press in one of its cells, or the keyboard's menu key.
   */
  onTableMenu?: (at: MenuPoint) => void;
  /**
   * How much of the window's top and bottom something drawn over the text covers, in px, read
   * each time the caret is scrolled into view, which keeps it between them.
   */
  covers?: () => Covers;
  className?: string;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const kept = useRef<Kept | null>(null);
  const scroll = useRef<Kept["scroll"] | null>(null);
  const formats = useRef(NO_FORMATS);
  const phrases = useMessages().clip.text.editor;

  const config = useEffectEvent((): Config & { text: EditorText } => ({
    text: text.get(),
    mode,
    readOnly,
    label,
    placeholder,
    phrases,
  }));
  const pasted = useEffectEvent(
    (event: ClipboardEvent, selection: readonly [number, number]) =>
      onPaste?.(event, selection) ?? false,
  );
  const mounted = useEffectEvent((el: HTMLElement | null) => onContentElement?.(el));
  const covered = useEffectEvent(() => covers?.() ?? NO_COVERS);
  const tableMenuAsked = useEffectEvent((at: MenuPoint) => onTableMenu?.(at));
  const reportSelection = useEffectEvent((update: ViewUpdate) => {
    if (!onSelection) return;
    const focused = update.view.hasFocus;
    if (update.focusChanged && !focused) onSelection(null);
    else if (focused && (update.selectionSet || update.focusChanged)) {
      const { anchor, head } = update.state.selection.main;
      onSelection({ anchor, head });
    }
  });
  const reportFormats = useEffectEvent((update: ViewUpdate) => {
    if (!onFormats || !formatStateChanged(update)) return;
    const now = formatStateAt(update.state);
    if (sameFormats(now, formats.current)) return;
    formats.current = now;
    onFormats(now);
  });
  const commandsMounted = useEffectEvent((view: EditorView | null) =>
    onCommands?.(
      view &&
        ((command) => {
          runCommand(view, command, text.get().undoManager);
          view.focus();
        }),
    ),
  );

  // React's <Activity> (as Next.js hides a page) runs these cleanups and the effects again:
  // the view is rebuilt from the state it kept.
  useEffect(() => {
    const parent = parentRef.current;
    if (!parent) return;
    const initial = config();
    const restored = kept.current;
    kept.current = null;
    const view = new EditorView({
      parent,
      scrollTo: restored?.scroll,
      state:
        restored?.state ??
        EditorState.create({
          doc: initial.text.text.toString(),
          extensions: [
            keepReadOnlyHistory,
            storableInput,
            sync.of(syncFor(initial.text)),
            undoKeys,
            formatKeys,
            keymap.of([{ key: "Enter", run: newLineKeepingIndent }, ...defaultKeymap]),
            EditorView.lineWrapping,
            EditorView.scrollMargins.of(() => covered()),
            steadyScroll(() => covered().top),
            editorTheme,
            formatting.of(formattingFor(initial.mode)),
            editable.of(editableFor(initial.readOnly)),
            labels.of(labelsFor(initial)),
            EditorView.domEventHandlers({
              paste: (event, v) => {
                const { from, to } = v.state.selection.main;
                return pasted(event, [from, to]);
              },
              // Dropped files are uploaded by the page, not read into the text.
              drop: (event) => event.dataTransfer?.types.includes("Files") ?? false,
            }),
            tableMenu(tableMenuAsked),
            remoteCursorsField,
            EditorView.updateListener.of((update) => {
              reportSelection(update);
              reportFormats(update);
            }),
          ],
        }),
    });
    viewRef.current = view;
    mounted(view.contentDOM);
    commandsMounted(view);
    return () => {
      mounted(null);
      commandsMounted(null);
      viewRef.current = null;
      kept.current = { state: view.state, scroll: scroll.current ?? view.scrollSnapshot() };
      scroll.current = null;
      view.destroy();
    };
  }, []);

  // A hidden page has no layout, so it reads as scrolled to the top: the scroll position is taken
  // before React hides it, which is before the effect above is cleaned up.
  useLayoutEffect(() => {
    return () => {
      scroll.current = viewRef.current?.scrollSnapshot() ?? null;
    };
  }, []);

  // A selection in a replaced text points into nothing, so a focused editor reports it again.
  const rebind = useEffectEvent((view: EditorView) => {
    bind(view, text.get());
    if (!view.hasFocus) return;
    const { anchor, head } = view.state.selection.main;
    onSelection?.({ anchor, head });
  });

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    bind(view, text.get());
    return text.subscribe(() => rebind(view));
  }, [text]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setRemoteCursors.of(remoteCursors) });
  }, [remoteCursors]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: reconfigure({ mode, readOnly, label, placeholder, phrases }),
    });
  }, [mode, readOnly, label, placeholder, phrases]);

  return <div ref={parentRef} className={className} />;
}
