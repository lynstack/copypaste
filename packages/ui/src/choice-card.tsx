"use client";

import { type ComponentProps, type ReactNode, useId } from "react";
import { PRESSABLE } from "./button.tsx";
import { ChevronRightIcon } from "./icons.tsx";

/**
 * One choice among a few, as a card the whole width of its container: an icon, its name and a
 * line on what it does, read with it. A button: what it starts is the caller's.
 */
export function ChoiceCard({
  icon,
  title,
  description,
  ...props
}: Omit<ComponentProps<"button">, "children" | "type" | "title"> & {
  icon: ReactNode;
  title: ReactNode;
  description: string;
}) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <button
      type="button"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={`flex w-full items-center gap-3 rounded-lg border border-border bg-card p-3 text-left ${PRESSABLE} hover:border-input hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50`}
      {...props}
    >
      <span
        aria-hidden
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={titleId} className="text-sm font-medium">
          {title}
        </span>
        <span id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </span>
      </span>
      <span aria-hidden className="shrink-0 text-muted-foreground">
        <ChevronRightIcon />
      </span>
    </button>
  );
}
