"use client";

import { Dialog, useDialog } from "@ark-ui/react/dialog";
import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useMessages } from "#/shared/i18n";
import { useMatchesMedia } from "#/shared/lib";
import { buttonVariants, Sheet, SlidersIcon } from "#/shared/ui";
import { escapeBelongsToControl } from "./cancel-on-escape";
import { carriedAcross, findInSettings, focusInSettings, type FocusInSettings } from "./cross-lg";
import { NoticeHostContext } from "./notice-host";
import { useDraftStore } from "./panel-drafts";

/** Tailwind's `lg`: from here the header's buttons hold the clip's settings. */
export const WIDE_SCREEN = "(min-width: 64rem)";

/** Whether the screen is wide now, as `matchMedia` says; wide without it, as `useMatchesMedia`. */
const screenIsWide = () => typeof matchMedia !== "function" || matchMedia(WIDE_SCREEN).matches;

/** Hands `found` what `find` finds once it shows, trying each frame for a few; else null. */
function whenShown(
  find: () => HTMLElement | null,
  found: (element: HTMLElement | null) => void,
  frames = 10,
) {
  const element = find();
  if (element || frames === 0) found(element);
  else requestAnimationFrame(() => whenShown(find, found, frames - 1));
}

/**
 * The clip's settings: which of them is open (`openRow`, a `PANEL_ROW`), for the header's
 * buttons from `lg` and below it for a modal sheet (Ark's Dialog) behind a button, which keeps the
 * page behind it inert and closes on Escape or a press outside. Closing the sheet closes its rows,
 * so it opens afresh. The page shows a setting with `showRow`. The forms in the settings keep
 * their state in `drafts`, which the page provides (`PanelDraftsContext`). Crossing `lg` carries
 * the setting focus was in to the other place, opened there with its forms as they were and focus
 * on the same control (`carryAcross`); nothing else stays open. `focusWhenGone` takes focus when
 * the sheet leaves the page holding it, a header's panel leaves with its button
 * (`closeLeavingPanel`), or the screen crosses `lg` with nothing carried, so it never drops to the
 * body.
 */
export function useClipPanel(focusWhenGone: RefObject<HTMLElement | null>) {
  // Without `matchMedia`, and on the server, wide.
  const wide = useMatchesMedia(WIDE_SCREEN, true);
  const [opening, setOpening] = useState(0);
  const [openRow, setOpenRow] = useState<string | null>(null);
  // Crossing `lg` closes what was open in the render that crosses, and `carryAcross` opens the
  // setting carried after the commit, from the row open before: a header's panel mounted open as
  // the sheet leaves closed again at once under Strict Mode (`pnpm dev`, measured in Chrome).
  const [openFor, setOpenFor] = useState(wide);
  const [rowBeforeCross, setRowBeforeCross] = useState<string | null>(null);
  if (openFor !== wide) {
    setOpenFor(wide);
    setRowBeforeCross(openRow);
    setOpenRow(null);
  }
  const drafts = useDraftStore(wide ? "wide" : "narrow");
  // The element that last took focus: once it left the page with its place, where it sat.
  const lastFocus = useRef<Element | null>(null);
  useEffect(() => {
    const took = (event: FocusEvent) => {
      lastFocus.current = event.target instanceof Element ? event.target : null;
    };
    document.addEventListener("focusin", took);
    return () => document.removeEventListener("focusin", took);
  }, []);
  /** The control focus goes to in the place the screen crossed to, until it took it. */
  const carried = useRef<FocusInSettings | null>(null);
  const crossTarget = () => (carried.current ? findInSettings(carried.current) : null);
  const rowToFocus = useRef<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const leftOpen = useRef(false);
  /** The sheet's line of the row last asked to show, once. */
  const takeRowToFocus = () => {
    const row = rowToFocus.current;
    rowToFocus.current = null;
    return row === null
      ? null
      : document.querySelector<HTMLElement>(`[data-summary-row="${CSS.escape(row)}"]`);
  };
  const dialog = useDialog({
    // The trap would select a field's text, which the next key typed would replace.
    initialFocusEl: () => takeRowToFocus() ?? crossTarget() ?? closeRef.current,
    // Focus normally goes back to the button, which may be leaving with the sheet. With a setting
    // carried, the header's panel takes it: the body, which takes none, keeps it from the text.
    finalFocusEl: () => {
      if (!leftOpen.current) return null;
      return carried.current ? document.body : focusWhenGone.current;
    },
    onOpenChange: ({ open }) => {
      if (open) leftOpen.current = false;
      // Closed by the user: the next opening starts afresh, as a new sheet would.
      else if (!leftOpen.current) {
        setOpening((count) => count + 1);
        setOpenRow(null);
        // Its forms end with it, before a reopening as it slides shut could take them up again.
        drafts.keepOnly(null);
      }
    },
    onEscapeKeyDown: (event) => {
      if (escapeBelongsToControl(event)) event.preventDefault();
    },
  });
  const carryAcross = useEffectEvent(() => {
    const held = lastFocus.current;
    const across = carriedAcross(
      held !== null && !held.isConnected ? focusInSettings(held, rowBeforeCross) : null,
      wide,
    );
    drafts.keepOnly(across?.focus.owner ?? null);
    carried.current = across?.focus ?? null;
    if (!across) {
      // What held focus left with the header's buttons or the sheet: focus goes on.
      if (document.activeElement === document.body) focusWhenGone.current?.focus();
      return;
    }
    setOpenRow(across.row);
    if (!wide) dialog.setOpen(true);
    // The sheet or panel focuses the target as it opens (`crossTarget`), asking a frame or so on.
    requestAnimationFrame(() =>
      whenShown(crossTarget, (target) => {
        if (target) {
          whenShown(
            () => null,
            () => (carried.current = null),
            2,
          );
          return;
        }
        carried.current = null;
        // Not drawn in this place after all (live sync's badge gone): nothing stays open for it,
        // and focus, which the sheet left for it, goes on.
        setOpenRow((row) => (row === across.row ? null : row));
        if (document.activeElement === document.body) focusWhenGone.current?.focus();
      }),
    );
  });
  const crossed = useRef(wide);
  useLayoutEffect(() => {
    if (crossed.current === wide) return;
    crossed.current = wide;
    carryAcross();
  }, [wide]);
  return {
    wide,
    drafts,
    dialog,
    closeRef,
    opening,
    openRow,
    setOpenRow,
    /**
     * The control a header's panel focuses as it opens: the one focus held before the screen grew
     * to `lg`, while it waits; else null.
     */
    crossTarget,
    /** Opens the sheet below `lg`; from `lg` the header's buttons show the settings. */
    open: () => {
      if (!wide) dialog.setOpen(true);
    },
    /**
     * Opens the setting `row`: from `lg` the header's button that holds it; below it the sheet,
     * with the row open and its line focused.
     */
    showRow: (row: string) => {
      setOpenRow(row);
      if (wide) return;
      rowToFocus.current = row;
      dialog.setOpen(true);
    },
    /**
     * Closes a header's panel whose button is leaving the page, focus going to `focusWhenGone`
     * where the panel held it.
     */
    closeLeavingPanel: (heldFocus: boolean) => {
      // Crossing `lg` takes every panel away at once: `carryAcross` decides what opens.
      if (!screenIsWide()) return;
      setOpenRow(null);
      if (heldFocus) focusWhenGone.current?.focus();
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
 * Opens the clip's settings as a sheet, below `lg`: a large button of the phone's bottom bar,
 * named in full, `children` (the expiry, short) after its icon.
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

/** The clip's settings in a bottom sheet, below `lg`. */
export function ClipPanel({ state, children }: { state: ClipPanelState; children: ReactNode }) {
  const t = useMessages();
  const { dialog, closeRef } = state;
  const showNoticesHere = use(NoticeHostContext);
  // Unmounting while open: the clip ended, or the screen grew to `lg`. A sheet closed by the
  // user unmounts too, but closed already.
  const leave = useEffectEvent(() => {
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
      <div key={state.opening} className="flex flex-col px-3">
        {children}
      </div>
      {/* The page's notices show here while it is open, stuck to its bottom. */}
      <div ref={showNoticesHere} className="contents" />
    </Sheet>
  );
}
