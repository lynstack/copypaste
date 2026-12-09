"use client";

import { Dialog, useDialog } from "@ark-ui/react/dialog";
import {
  use,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useMessages } from "#/shared/i18n";
import { useMatchesMedia } from "#/shared/lib";
import { buttonVariants, Sheet, SlidersIcon } from "#/shared/ui";
import { escapeBelongsToControl } from "./cancel-on-escape";
import { NoticeHostContext } from "./notice-host";

/** Tailwind's `lg`: from here the panel is a column beside the text. */
export const WIDE_SCREEN = "(min-width: 64rem)";

const isTextField = (element: Element) =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

/** A field's caret or selection; null for an element that has none. */
function selectionOf(element: Element): [number, number] | null {
  if (!isTextField(element)) return null;
  const { selectionStart, selectionEnd } = element;
  return selectionStart === null || selectionEnd === null ? null : [selectionStart, selectionEnd];
}

/**
 * The clip's panel: a column from `lg`, and below it a modal sheet (Ark's Dialog) behind a
 * button, which keeps the page behind it inert and closes on Escape or a press outside.
 * Its contents are one tree whose element moves between the two, so crossing `lg` keeps what
 * they hold and the focus in them, opening the sheet for that focus; closing the sheet clears
 * them. `focusWhenGone` takes focus when the panel leaves the page while holding it (the clip
 * ended), so it never drops to the body. It holds which of its rows is open (`openRow`), so the
 * page can show one (`showRow`).
 */
export function useClipPanel(focusWhenGone: RefObject<HTMLElement | null>) {
  // Without `matchMedia` (tests), and on the server, a column.
  const wide = useMatchesMedia(WIDE_SCREEN, true);
  // Only the browser renders a clip: the page's server render is its skeleton.
  const [body] = useState(() => document.createElement("div"));
  const [opening, setOpening] = useState(0);
  const [openRow, setOpenRow] = useState<string | null>(null);
  /** Each request to show a row while the panel is a column, whose line then takes focus. */
  const [rowShown, setRowShown] = useState(0);
  const rowToFocus = useRef<string | null>(null);
  const rowLine = (row: string) =>
    body.querySelector<HTMLElement>(`[data-summary-row="${CSS.escape(row)}"]`);
  /** The line of the row last asked to show, once: for whichever container shows it. */
  const takeRowToFocus = () => {
    const row = rowToFocus.current;
    rowToFocus.current = null;
    return row === null ? null : rowLine(row);
  };
  const closeRef = useRef<HTMLButtonElement>(null);
  const leftOpen = useRef(false);
  /** What held focus in the contents when their last container left, for the next to give back. */
  const leftFocus = useRef<{ element: HTMLElement; selection: [number, number] | null }>(null);
  const focusInBody = (element: Element | null) =>
    element instanceof HTMLElement && body.contains(element) ? element : null;
  const carriedFocus = () => focusInBody(leftFocus.current?.element ?? null);
  /** Focuses what the last container held focus on, with its caret; whether there was one. */
  const giveBackFocus = () => {
    const element = carriedFocus();
    if (!element) return false;
    element.focus();
    const selection = leftFocus.current?.selection;
    if (selection && isTextField(element)) element.setSelectionRange(...selection);
    return true;
  };
  const dialog = useDialog({
    // The trap would select a field's text, which the next key typed would replace.
    initialFocusEl: () => takeRowToFocus() ?? (giveBackFocus() ? false : closeRef.current),
    // Focus normally goes back to the button, which may be leaving with the sheet; the column
    // that replaces it may hold focus already.
    finalFocusEl: () =>
      leftOpen.current ? (focusInBody(document.activeElement) ?? focusWhenGone.current) : null,
    onOpenChange: ({ open }) => {
      if (open) leftOpen.current = false;
      // Closed by the user: the next opening starts afresh, as a new sheet would.
      else if (!leftOpen.current) {
        setOpening((count) => count + 1);
        setOpenRow(null);
      }
    },
    onEscapeKeyDown: (event) => {
      if (escapeBelongsToControl(event)) event.preventDefault();
    },
  });
  return {
    wide,
    dialog,
    closeRef,
    focusWhenGone,
    body,
    opening,
    openRow,
    setOpenRow,
    rowShown,
    takeRowToFocus,
    /** Opens the sheet below `lg`; from `lg` the panel shows already. */
    open: () => {
      if (!wide) dialog.setOpen(true);
    },
    /** Opens the panel's row `row`, opening the sheet first below `lg`, and focuses its line. */
    showRow: (row: string) => {
      setOpenRow(row);
      rowToFocus.current = row;
      if (wide) setRowShown((count) => count + 1);
      else dialog.setOpen(true);
    },
    carriedFocus,
    giveBackFocus,
    /** Records what holds focus in the contents, if anything, before their container leaves. */
    carryFocus: () => {
      const element = focusInBody(document.activeElement);
      leftFocus.current = element && { element, selection: selectionOf(element) };
    },
    /** Closes a sheet that is leaving the page while open. */
    closeLeaving: () => {
      leftOpen.current = true;
      dialog.setOpen(false);
    },
  };
}

type ClipPanelState = ReturnType<typeof useClipPanel>;

/**
 * Opens the clip's panel as a sheet, below the width where it is a column: a large button of the
 * phone's bottom bar, named in full, `children` (the expiry, short) after its icon.
 */
export function ClipPanelButton({
  state,
  children,
}: {
  state: ClipPanelState;
  children?: ReactNode;
}) {
  const t = useMessages().clip.panel;
  return (
    <Dialog.RootProvider value={state.dialog}>
      <Dialog.Trigger
        className={buttonVariants({
          variant: "secondary",
          size: "lg",
          shape: "large",
          className: "min-w-12 shrink-0",
        })}
      >
        <SlidersIcon />
        <span className="sr-only">{t.title}</span>
        {children}
      </Dialog.Trigger>
    </Dialog.RootProvider>
  );
}

/** The clip's settings and actions: a column from `lg`, a bottom sheet below it. */
export function ClipPanel({ state, children }: { state: ClipPanelState; children: ReactNode }) {
  return (
    <>
      {/* First: React removes siblings in order, so the container leaving with the panel can
          still see the focus its contents hold. */}
      {state.wide ? <PanelColumn state={state} /> : <PanelSheet state={state} />}
      {createPortal(
        <div key={state.opening} className="flex flex-col">
          {children}
        </div>,
        state.body,
      )}
    </>
  );
}

/** Where the panel's contents show: their element moves here while this is on the page. */
function PanelBody({ state }: { state: ClipPanelState }) {
  return (
    <div
      ref={(slot) => {
        // Moving an element blurs what it holds: only when it is somewhere else.
        if (slot && state.body.parentNode !== slot) slot.appendChild(state.body);
      }}
    />
  );
}

function PanelColumn({ state }: { state: ClipPanelState }) {
  const t = useMessages().clip.panel;
  const titleId = useId();
  const { rowShown, takeRowToFocus } = state;
  // After the render that opened it, its line is on the page.
  const focusShownRow = useEffectEvent(() => takeRowToFocus()?.focus());
  useLayoutEffect(() => {
    if (rowShown > 0) focusShownRow();
  }, [rowShown]);
  const { focusWhenGone, carryFocus, carriedFocus, giveBackFocus } = state;
  // The sheet this replaced held focus: it goes back to the same control, here.
  const arrive = useEffectEvent(() => {
    giveBackFocus();
  });
  useLayoutEffect(() => arrive(), []);
  // A layout cleanup runs before the column leaves the DOM, while it can still hold focus.
  const leave = useEffectEvent(() => {
    carryFocus();
    if (carriedFocus()) focusWhenGone.current?.focus();
  });
  useLayoutEffect(() => () => leave(), []);
  return (
    <aside aria-labelledby={titleId} className="flex flex-col gap-3">
      <h2
        id={titleId}
        className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
      >
        {t.title}
      </h2>
      <PanelBody state={state} />
    </aside>
  );
}

function PanelSheet({ state }: { state: ClipPanelState }) {
  const t = useMessages();
  const { dialog, closeRef } = state;
  const showNoticesHere = use(NoticeHostContext);
  // The column this replaced held focus: the sheet opens to give it back.
  const arrive = useEffectEvent(() => {
    if (state.carriedFocus()) dialog.setOpen(true);
  });
  useLayoutEffect(() => arrive(), []);
  // Unmounting while open: the clip ended, or the screen grew to `lg`. A sheet closed by the
  // user unmounts too, but closed already.
  const leave = useEffectEvent(() => {
    state.carryFocus();
    if (dialog.open) state.closeLeaving();
  });
  useLayoutEffect(() => () => leave(), []);
  return (
    <Sheet
      value={dialog}
      title={t.clip.panel.title}
      closeLabel={t.common.close}
      closeRef={closeRef}
    >
      <div className="px-3">
        <PanelBody state={state} />
      </div>
      {/* The page's notices show here while it is open, stuck to its bottom. */}
      <div ref={showNoticesHere} className="contents" />
    </Sheet>
  );
}
