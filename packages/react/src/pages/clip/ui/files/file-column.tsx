"use client";

import { cva } from "@lynstack/class-recipe";
import { useRef, useState, type ReactNode } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, useFocusFallback } from "#/shared/ui";

/** The most rows a column of the files card shows before it offers to show them all. */
const ROWS_SHOWN = 5;

/** A column of the files card: drawn as the drop target while files are dragged over the page. */
export const fileColumn = cva({
  // A container: a narrow column's rows show their actions' icons alone (`@max-xl:`).
  base: "@container flex min-w-0 flex-col gap-2 p-4 transition-colors",
  variants: { dropping: { true: "bg-primary/10", false: "" } },
});

/**
 * One column of the files card: its heading (`title`, `headingId`) with `action` at its end, its
 * rows, and a line of `hint` under them. Focus that a removed row takes away falls back to the
 * heading.
 */
export function FileColumn({
  headingId,
  title,
  action,
  hint,
  dropping = false,
  className,
  children,
}: {
  headingId: string;
  title: ReactNode;
  action?: ReactNode;
  hint?: ReactNode;
  /** Files are dragged over the page and would land here. */
  dropping?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepsFocus = useFocusFallback(() => headingRef.current);
  return (
    <section
      aria-labelledby={headingId}
      className={fileColumn({ dropping, className })}
      {...keepsFocus}
    >
      <div className="flex min-h-8 items-center gap-2">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="flex-1 text-sm font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
      {hint && (
        <div className="flex min-h-7 items-center gap-2 text-xs text-muted-foreground">{hint}</div>
      )}
    </section>
  );
}

// Plain classes, not a recipe: `border-2` and `border-dashed` both set the border's style, as
// Tailwind writes them, which a recipe's check takes for a conflict.
const EMPTY_NOTE =
  "flex min-h-13 items-center gap-2.5 rounded-lg border-2 border-dashed px-3 py-2 text-sm [&_svg]:size-4.5 [&_svg]:shrink-0";

/** What a column says while it holds no row, in a dashed box: where files go, or why not. */
export function EmptyNote({
  icon,
  dropping = false,
  children,
}: {
  icon: ReactNode;
  dropping?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      className={`${EMPTY_NOTE} ${dropping ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
    >
      <span aria-hidden className="flex">
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}

/**
 * How many of a column's `total` rows show: `ROWS_SHOWN` at first, all once asked; and the
 * button that asks, or shows fewer again, null while they all fit.
 */
export function useShownRows(total: number): { shown: number; toggle: ReactNode } {
  const t = useMessages().clip.files;
  const [all, setAll] = useState(false);
  if (total <= ROWS_SHOWN) return { shown: total, toggle: null };
  return {
    shown: all ? total : ROWS_SHOWN,
    toggle: (
      <Button
        variant="ghost"
        size="xs"
        aria-expanded={all}
        className="self-start"
        onClick={() => setAll(!all)}
      >
        {all ? t.showFewer : t.showAll(total)}
      </Button>
    ),
  };
}
