"use client";

import { cva, sva } from "@lynstack/class-recipe";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Button } from "./button.tsx";
import { AlertIcon, CheckIcon, XIcon } from "./icons.tsx";
import { OVERLAY_LAYER } from "./layers.ts";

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
  base: `fixed inset-x-4 bottom-4 ${OVERLAY_LAYER} mx-auto flex max-w-md flex-col`,
  variants: {
    // Above a phone's bottom bar, so a toast never hides its buttons.
    raised: { true: "max-sm:bottom-[calc(5rem+env(safe-area-inset-bottom))]", false: "" },
  },
  defaultVariants: { raised: false },
});

/**
 * How long a notice other than an error stays before it fades, counted again from the start
 * each time the pointer or focus leaves it (WCAG 2.2.1).
 */
export const NOTICE_SHOWN_MS = 6_000;

/**
 * Toasts at the bottom of the screen. Errors stay until dismissed, so none is missed; others
 * fade after `NOTICE_SHOWN_MS`, never while pointed at or focused.
 */
export function Notices({
  notices,
  onDismiss,
  dismissLabel,
  raised,
}: {
  notices: Notice[];
  onDismiss: (id: number) => void;
  /** What each notice's close button says. */
  dismissLabel: string;
  /** The page has a bar along the bottom of a phone's screen. */
  raised?: boolean;
}) {
  const items = (tone: Notice["tone"]) =>
    notices
      .filter((n) => n.tone === tone)
      .map((n) => (
        <NoticeItem key={n.id} notice={n} onDismiss={onDismiss} dismissLabel={dismissLabel} />
      ));
  // The live regions stay mounted: screen readers may skip one inserted along with its text.
  // Not atomic, so a new notice is read alone, not with the ones already shown.
  return (
    <div className={noticeStack({ raised })}>
      <div role="alert" aria-atomic="false" className="flex flex-col gap-2">
        {items("error")}
      </div>
      <div
        role="status"
        aria-atomic="false"
        className="flex flex-col gap-2 [:not(:empty)+&:not(:empty)]:mt-2"
      >
        {items("info")}
      </div>
    </div>
  );
}

function NoticeItem({
  notice,
  onDismiss,
  dismissLabel,
}: {
  notice: Notice;
  onDismiss: (id: number) => void;
  dismissLabel: string;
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
      <p className="flex-1 text-pretty">{notice.text}</p>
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
