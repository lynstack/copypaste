"use client";

import { cva, sva } from "@lynstack/class-recipe";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button.tsx";
import { AlertIcon, CheckIcon, XIcon } from "./icons.tsx";
import { NOTICE_LAYER } from "./layers.ts";
import { announce, mountAnnouncer, type Politeness } from "./live-announcer.ts";

export const toast = sva({
  slots: ["root", "icon"],
  base: {
    root: "flex items-start gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg",
    icon: "mt-0.5",
  },
  variants: {
    tone: {
      info: { root: "border-border", icon: "text-primary" },
      error: { root: "border-destructive/40", icon: "text-destructive" },
    },
  },
});

export type Notice = { id: number; tone: "error" | "info"; text: ReactNode };

export const noticeStack = cva({
  base: "flex flex-col",
  variants: {
    // Over the page, or in the flow of what holds them (a modal), stuck to its bottom.
    placement: { page: `fixed inset-x-4 ${NOTICE_LAYER} mx-auto max-w-md`, inside: "sticky pt-3" },
    // Above a bottom bar the page shows below `lg`, so a toast never hides its buttons: over the
    // page alone, so its classes are in the compound variants.
    raised: { true: "", false: "" },
  },
  compoundVariants: [
    { variants: { placement: "page", raised: false }, className: "bottom-4" },
    {
      variants: { placement: "page", raised: true },
      className: "bottom-4 max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom))]",
    },
    { variants: { placement: "inside", raised: false }, className: "bottom-0" },
    { variants: { placement: "inside", raised: true }, className: "bottom-0" },
  ],
  defaultVariants: { placement: "page", raised: false },
});

/**
 * How long a notice other than an error stays before it fades, counted again from the start
 * each time the pointer or focus leaves it (WCAG 2.2.1).
 */
export const NOTICE_SHOWN_MS = 6_000;

/** How each tone is read: an error interrupts, the rest waits for a pause. */
const READ_AS: Record<Notice["tone"], Politeness> = { error: "assertive", info: "polite" };

/**
 * Toasts at the bottom of the screen, over every overlay but a modal, which holds them `inside`
 * while open. Errors stay until dismissed, so none is missed; others fade after
 * `NOTICE_SHOWN_MS`, never while pointed at or focused. Each is read once, as it first shows,
 * through the live announcer (`announce`), not from here: a modal hides the page, live regions
 * included, from screen readers.
 */
export function Notices({
  notices,
  onDismiss,
  dismissLabel,
  raised,
  inside = null,
}: {
  notices: Notice[];
  onDismiss: (id: number) => void;
  /** What each notice's close button says. */
  dismissLabel: string;
  /** The page has a bar along the bottom of a phone's screen. */
  raised?: boolean;
  /**
   * Where to show them instead, in its flow: a modal open over the page, which keeps focus and
   * screen readers in it, and which a toast over the page would cover. Moved in or out, a notice
   * is shown anew: its fade starts over.
   */
  inside?: HTMLElement | null;
}) {
  // By id, here: a notice moved into or out of a modal is shown anew, never read again.
  const announced = useRef(new Set<number>());
  /** Reads `notice`'s words, as `text` shows them, the first time it shows (null: taken away). */
  const announceOnce = (notice: Notice, text: HTMLElement | null) => {
    if (!text || announced.current.has(notice.id)) return;
    announced.current.add(notice.id);
    announce(text.textContent, READ_AS[notice.tone]);
  };
  const items = (tone: Notice["tone"]) =>
    notices
      .filter((n) => n.tone === tone)
      .map((n) => (
        <NoticeItem
          key={n.id}
          notice={n}
          onDismiss={onDismiss}
          dismissLabel={dismissLabel}
          onShown={(text) => announceOnce(n, text)}
        />
      ));
  // The announcer's regions are there before the first notice, so it is read.
  useEffect(() => void mountAnnouncer(), []);
  const stack = (
    <div className={noticeStack({ raised, placement: inside ? "inside" : "page" })}>
      <div className="flex flex-col gap-2">{items("error")}</div>
      <div className="flex flex-col gap-2 [:not(:empty)+&:not(:empty)]:mt-2">{items("info")}</div>
    </div>
  );
  // Nothing in the modal while there is nothing to show: its padding would sit under its controls.
  if (!inside) return stack;
  return notices.length > 0 ? createPortal(stack, inside) : null;
}

function NoticeItem({
  notice,
  onDismiss,
  dismissLabel,
  onShown,
}: {
  notice: Notice;
  onDismiss: (id: number) => void;
  dismissLabel: string;
  /** Given the element showing the notice's words as it is attached, null as it is taken away. */
  onShown: (text: HTMLElement | null) => void;
}) {
  const classNames = toast({ tone: notice.tone });
  // A new `onDismiss` from the parent doesn't restart the countdown.
  const dismiss = useEffectEvent(() => onDismiss(notice.id));
  const [pointedAt, setPointedAt] = useState(false);
  const [focused, setFocused] = useState(false);
  // Held while read or reached, so it never fades under the person using it.
  const fades = notice.tone !== "error" && !pointedAt && !focused;
  useEffect(() => {
    if (!fades) return;
    const id = setTimeout(dismiss, NOTICE_SHOWN_MS);
    return () => clearTimeout(id);
  }, [fades]);
  return (
    <div
      className={classNames.root}
      onPointerEnter={() => setPointedAt(true)}
      onPointerLeave={() => setPointedAt(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className={classNames.icon}>
        {notice.tone === "error" ? <AlertIcon /> : <CheckIcon />}
      </span>
      <p ref={onShown} className="flex-1 text-pretty">
        {notice.text}
      </p>
      <Button
        variant="ghost"
        size="icon-xs"
        className="-mt-0.5 -mr-2"
        onClick={() => onDismiss(notice.id)}
        aria-label={dismissLabel}
      >
        <XIcon />
      </Button>
    </div>
  );
}
