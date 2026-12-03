"use client";

import { sva } from "@lynstack/class-recipe";
import type { ReactNode } from "react";
import { Button } from "./button.tsx";
import { XIcon } from "./icons.tsx";
import { useAnnouncement } from "./live-announcer.ts";
import { Reveal } from "./reveal.tsx";

// Three columns: the icon, the message with its actions under it (aligned with the text, however
// long it runs), and the close button at the top right. A card sits in the content; a strip runs
// the page's full width, under its header, its grid in the page's width.
export const banner = sva({
  slots: ["frame", "root", "icon", "body"],
  base: {
    frame: "",
    root: "grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 text-sm",
    icon: "text-base",
    body: "flex min-w-0 flex-col gap-2.5 py-0.5 text-pretty",
  },
  variants: {
    tone: {
      neutral: { frame: "border-border bg-card text-foreground", icon: "text-muted-foreground" },
      // Something in progress, as a strip under the header's card.
      muted: { frame: "border-border bg-muted text-foreground", icon: "text-muted-foreground" },
      danger: {
        frame: "border-destructive/40 bg-destructive/10 text-foreground",
        icon: "text-destructive",
      },
      warning: {
        frame: "border-warning-border bg-warning text-warning-foreground",
        icon: "text-warning-foreground",
      },
    },
    layout: {
      card: { frame: "rounded-xl border", root: "py-2.5 pr-2 pl-3.5", icon: "pt-0.5", body: "" },
      // From `sm` its actions sit at the end of the line, which is wide enough for them.
      strip: {
        frame: "border-b",
        root: "page-width py-3 sm:items-center",
        icon: "max-sm:pt-0.5",
        body: "sm:flex-row sm:items-center sm:justify-between sm:gap-4",
      },
    },
  },
  defaultVariants: { tone: "neutral", layout: "card" },
});

/**
 * Inline message above content, sliding open as it shows and closed as `open` turns false
 * (`Reveal`) rather than pushing what is below at once. `reads` are the words read to screen
 * readers as it shows and as they change, through the live announcer, which a modal over the page
 * doesn't hide (an alert in the page it would): its message alone, never its controls. A danger
 * message passes them, or nothing reads it. `labelledBy` makes it a region of controls named by
 * that text.
 */
export function Banner({
  children,
  tone,
  layout,
  open = true,
  icon,
  actions,
  dismiss,
  reads = "",
  labelledBy,
  appear = true,
}: {
  /** The message. */
  children: ReactNode;
  tone?: "danger" | "warning" | "muted";
  /** A card in the content, or a strip across the page under its header. */
  layout?: "card" | "strip";
  /** Shown; turning false slides it closed, then it leaves the page. */
  open?: boolean;
  icon?: ReactNode;
  /** Buttons or a form, under the message. */
  actions?: ReactNode;
  /** A close button at the top right, named `label`. */
  dismiss?: { label: string; onDismiss: () => void };
  /** What screen readers are read of it, assertively; none: nothing. */
  reads?: string;
  /** Id of the text that names it, for a banner holding a form. */
  labelledBy?: string;
  /** Slides open as it first shows; false for one there as the page loaded. */
  appear?: boolean;
}) {
  useAnnouncement(open ? reads : "", { politeness: "assertive", onMount: true });
  const classNames = banner({ tone, layout });
  return (
    <Reveal open={open} appear={appear}>
      <div
        role={labelledBy ? "region" : undefined}
        aria-labelledby={labelledBy}
        className={classNames.frame}
      >
        <div className={classNames.root}>
          <span className={classNames.icon}>{icon}</span>
          <div className={classNames.body}>
            <div>{children}</div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
          {dismiss ? (
            <Button
              variant="ghost"
              size="icon-xs"
              className="-mt-0.5"
              aria-label={dismiss.label}
              onClick={dismiss.onDismiss}
            >
              <XIcon />
            </Button>
          ) : (
            <span />
          )}
        </div>
      </div>
    </Reveal>
  );
}
