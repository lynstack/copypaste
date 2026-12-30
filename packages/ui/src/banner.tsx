"use client";

import { Banner as GomBanner } from "@lynstack/gom-react/banner";
import type { ReactNode } from "react";
import { useAnnouncement } from "./live-announcer.ts";
import { Reveal } from "./reveal.tsx";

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
  const box = {
    variant: tone === "danger" ? "destructive" : tone === "warning" ? "warning" : "neutral",
    layout: layout === "strip" ? "strip" : "box",
    column: layout === "strip" ? "var(--container-page)" : undefined,
    icon: icon ? <span className="flex [&>svg]:size-5">{icon}</span> : undefined,
    actions,
    children,
  } as const;
  return (
    <Reveal open={open} appear={appear}>
      <div role={labelledBy ? "region" : undefined} aria-labelledby={labelledBy}>
        {dismiss ? (
          <GomBanner {...box} onClose={dismiss.onDismiss} closeLabel={dismiss.label} />
        ) : (
          <GomBanner {...box} />
        )}
      </div>
    </Reveal>
  );
}
