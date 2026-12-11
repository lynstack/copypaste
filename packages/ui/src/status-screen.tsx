"use client";

import { cva, type VariantsOf } from "@lynstack/class-recipe";
import { useEffect, useRef, type ReactNode } from "react";

export const screenIcon = cva({
  base: "grid size-12 place-items-center rounded-full text-2xl",
  variants: {
    tone: {
      primary: "bg-primary/10 text-primary",
      destructive: "bg-destructive/10 text-destructive",
      muted: "bg-muted text-muted-foreground",
    },
  },
  defaultVariants: { tone: "muted" },
});

/**
 * A full-screen state (not found, gone, sealed, locked, failed), centered on the page, laid out
 * alike: an icon, the heading, what happened, what to do, and below that anything kept for the
 * person (text that couldn't be saved). It fades in, as it takes the place of what was shown.
 */
export function StatusScreen({
  icon,
  tone,
  title,
  description,
  actions,
  focusTitle = true,
  titleId,
  descriptionId,
  children,
}: {
  /** Decorative: the heading says what happened. */
  icon: ReactNode;
  tone?: VariantsOf<typeof screenIcon>["tone"];
  title: ReactNode;
  description?: ReactNode;
  /** Buttons, links or a form: what the person can do next. */
  actions?: ReactNode;
  /** False when an action takes focus itself, described by the title and description. */
  focusTitle?: boolean;
  titleId?: string;
  descriptionId?: string;
  children?: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center transition-opacity duration-200 starting:opacity-0">
      <span aria-hidden className={screenIcon({ tone })}>
        {icon}
      </span>
      <ScreenTitle id={titleId} takeFocus={focusTitle}>
        {title}
      </ScreenTitle>
      {description && (
        <p id={descriptionId} className="mt-2 max-w-md text-sm text-pretty text-muted-foreground">
          {description}
        </p>
      )}
      {actions && <div className="mt-6 flex w-full flex-wrap justify-center gap-2">{actions}</div>}
      <div className="mt-6 w-full text-left empty:hidden">{children}</div>
    </main>
  );
}

/**
 * The screen's heading. It takes focus on mount, unless an action does, so keyboard and
 * screen-reader users land on the new screen instead of a vanished button.
 */
function ScreenTitle({
  id,
  takeFocus,
  children,
}: {
  id?: string;
  takeFocus: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeFocus) ref.current?.focus();
  }, [takeFocus]);
  return (
    <h1
      ref={ref}
      id={id}
      tabIndex={-1}
      className="mt-4 text-xl font-semibold tracking-tight text-balance outline-none"
    >
      {children}
    </h1>
  );
}
