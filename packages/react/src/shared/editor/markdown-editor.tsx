"use client";

import { defaultKeymap, insertNewlineKeepIndent } from "@codemirror/commands";
import { Compartment, EditorState, Prec, type TransactionSpec } from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder as placeholderText,
  type Command,
  type ViewUpdate,
} from "@codemirror/view";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { yCollab, ySyncAnnotation, ySyncFacet, yUndoManagerKeymap } from "y-codemirror.next";
import type * as Y from "yjs";
import { changeBetween } from "#/shared/lib";
import { codeBlockView } from "./code-blocks";
import { editorTheme } from "./editor-theme";
import { formatKeys } from "./format-keys";
import { linkAt, openLink } from "./links";
import { formattedMarkdown } from "./live-preview";
import { FORMAT_COMMANDS, formatStateAt, type Format, type FormatState } from "./markdown-format";
import { markdownKeys } from "./markdown-keys";
import { markdownSyntax } from "./markdown-syntax";
import {
  remoteCursors as remoteCursorsField,
  setRemoteCursors,
  type LocalSelection,
  type RemoteCursor,
} from "./remote-cursors";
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

const sync = new Compartment();
const formatting = new Compartment();
const editable = new Compartment();
const labels = new Compartment();

type Config = { formatted: boolean; readOnly: boolean; label: string; placeholder: string };

/** Ctrl-click, or Cmd-click on Apple devices, as editors and browsers open links. */
const opensLink = (event: MouseEvent) =>
  event.button === 0 &&
  (/Mac|iPhone|iPad/.test(navigator.userAgent) ? event.metaKey : event.ctrlKey);

/** What a hidden editor keeps for when it is shown again: text, selection and scroll. */
type Kept = { state: EditorState; scroll: ReturnType<EditorView["scrollSnapshot"]> };

// Raw text is parsed too, so formats know what the selection is in; only nothing is drawn.
const formattingFor = (formatted: boolean) =>
  formatted ? [markdownSyntax, formattedMarkdown, codeBlockView, markdownKeys] : [markdownSyntax];
const editableFor = (readOnly: boolean) => EditorState.readOnly.of(readOnly);
const labelsFor = ({ readOnly, label, placeholder }: Config) => [
  EditorView.contentAttributes.of({
    "aria-label": label,
    // Focusable to select and copy, as a read-only textarea is, but with no on-screen keyboard.
    ...(readOnly ? { "aria-readonly": "true", inputmode: "none" } : {}),
  }),
  placeholder ? placeholderText(placeholder) : [],
];
const reconfigure = (config: Config) => [
  formatting.reconfigure(formattingFor(config.formatted)),
  editable.reconfigure(editableFor(config.readOnly)),
  labels.reconfigure(labelsFor(config)),
];

const syncFor = ({ text, undoManager }: EditorText) => yCollab(text, null, { undoManager });

/**
 * Undo and redo that leave read-only text alone. Yjs's commands change the shared text without
 * asking the editor, so they are stopped before they run, not filtered after.
 */
const undoKeys = keymap.of(
  yUndoManagerKeymap.map((binding) => ({
    ...binding,
    run: (view: EditorView) => view.state.readOnly || (binding.run?.(view) ?? false),
  })),
);
const HISTORY_INPUTS = new Set(["historyUndo", "historyRedo"]);
const keepReadOnlyHistory = Prec.highest(
  EditorView.domEventHandlers({
    beforeinput: (event, view) => {
      if (!view.state.readOnly || !HISTORY_INPUTS.has(event.inputType)) return false;
      event.preventDefault();
      return true;
    },
  }),
);

const sameSet = (a: ReadonlySet<Format>, b: ReadonlySet<Format>) =>
  a.size === b.size && [...a].every((format) => b.has(format));
const sameFormats = (a: FormatState, b: FormatState) =>
  sameSet(a.pressed, b.pressed) && sameSet(a.unavailable, b.unavailable);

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
 * A plain-text editor that shows Markdown formatted as it is typed (`formatted`), hiding the
 * markup wherever the caret isn't. It edits `text`, which other devices may change as it is
 * typed; undo undoes only this editor's edits.
 */
export function MarkdownEditor({
  text,
  formatted,
  readOnly,
  label,
  placeholder,
  onPaste,
  onContentElement,
  onCaretLink,
  remoteCursors = NO_CURSORS,
  onSelection,
  onFormats,
  onFormatter,
  bottomCover,
  className,
}: {
  text: TextSource;
  formatted: boolean;
  readOnly: boolean;
  label: string;
  placeholder: string;
  /** Runs before the editor pastes; returns true when it took the paste itself. */
  onPaste?: (event: ClipboardEvent, selection: readonly [number, number]) => boolean;
  /** The element that takes focus and the keyboard, while the editor is mounted; null after. */
  onContentElement?: (el: HTMLElement | null) => void;
  /**
   * The openable address of the formatted link the caret is in, once the caret has been placed;
   * null when it is in none. Called when it changes.
   */
  onCaretLink?: (url: string | null) => void;
  /** The other devices' carets and selections to show. */
  remoteCursors?: readonly RemoteCursor[];
  /** This editor's selection whenever it is set while focused; null when focus leaves. */
  onSelection?: (selection: LocalSelection | null) => void;
  /** The formats the selection is in, and those it can't take, whenever they change. */
  onFormats?: (formats: FormatState) => void;
  /**
   * How to apply a format to the selection, focusing the editor, while the editor is mounted;
   * null after.
   */
  onFormatter?: (apply: ((format: Format) => void) | null) => void;
  /**
   * How much of the window's bottom something drawn over the text covers, in px, read each time
   * the caret is scrolled into view, which keeps it above that.
   */
  bottomCover?: () => number;
  className?: string;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const kept = useRef<Kept | null>(null);
  const scroll = useRef<Kept["scroll"] | null>(null);
  /** Whether the editor has had focus: until then the caret sits where no one put it. */
  const caretPlaced = useRef(false);
  const caretLink = useRef<string | null>(null);
  const formats = useRef<FormatState>({ pressed: new Set(), unavailable: new Set() });

  const config = useEffectEvent((): Config & { text: EditorText } => ({
    text: text.get(),
    formatted,
    readOnly,
    label,
    placeholder,
  }));
  const pasted = useEffectEvent(
    (event: ClipboardEvent, selection: readonly [number, number]) =>
      onPaste?.(event, selection) ?? false,
  );
  const mounted = useEffectEvent((el: HTMLElement | null) => onContentElement?.(el));
  const covered = useEffectEvent(() => bottomCover?.() ?? 0);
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
    if (!onFormats || !(update.docChanged || update.selectionSet)) return;
    const now = formatStateAt(update.state);
    if (sameFormats(now, formats.current)) return;
    formats.current = now;
    onFormats(now);
  });
  const formatterMounted = useEffectEvent((view: EditorView | null) =>
    onFormatter?.(
      view &&
        ((format) => {
          FORMAT_COMMANDS[format](view);
          view.focus();
        }),
    ),
  );
  const reportLink = useEffectEvent((state: EditorState) => {
    // Raw text shows a link's address as typed, with nothing to open it by.
    const shown = caretPlaced.current && config().formatted;
    const url = shown ? linkAt(state, state.selection.main.head) : null;
    if (url === caretLink.current) return;
    caretLink.current = url;
    onCaretLink?.(url);
  });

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
            EditorView.scrollMargins.of(() => ({ bottom: covered() })),
            editorTheme,
            formatting.of(formattingFor(initial.formatted)),
            editable.of(editableFor(initial.readOnly)),
            labels.of(labelsFor(initial)),
            EditorView.domEventHandlers({
              paste: (event, v) => {
                const { from, to } = v.state.selection.main;
                return pasted(event, [from, to]);
              },
              // Dropped files are uploaded by the page, not read into the text.
              drop: (event) => event.dataTransfer?.types.includes("Files") ?? false,
              focus: (_event, v) => {
                caretPlaced.current = true;
                reportLink(v.state);
              },
              mousedown: (event, v) => {
                const link = event.target instanceof Element && event.target.closest(".cm-md-link");
                if (!link || !opensLink(event)) return false;
                const url = linkAt(v.state, v.posAtDOM(link));
                if (!url) return false;
                event.preventDefault();
                openLink(url);
                return true;
              },
            }),
            remoteCursorsField,
            EditorView.updateListener.of((update) => {
              reportLink(update.state);
              reportSelection(update);
              reportFormats(update);
            }),
          ],
        }),
    });
    viewRef.current = view;
    mounted(view.contentDOM);
    formatterMounted(view);
    return () => {
      mounted(null);
      formatterMounted(null);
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
      effects: reconfigure({ formatted, readOnly, label, placeholder }),
    });
  }, [formatted, readOnly, label, placeholder]);

  return <div ref={parentRef} className={className} />;
}
