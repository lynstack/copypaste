"use client";

import { Switch as ArkSwitch } from "@ark-ui/react/switch";
import { cva, cx } from "@lynstack/class-recipe";
import { createContext, use, useId, useRef, useState, type ReactNode } from "react";
import { useFocusFallback } from "./focus-fallback.ts";
import { ChevronRightIcon } from "./icons.tsx";
import { Reveal } from "./reveal.tsx";
import { switchThumb, switchTrack } from "./switch.tsx";

// A list of settings, each one line: an icon, its name and, at the line's end, a summary of its
// state. A row with
// controls opens below its line, one row at a time (a disclosure, WAI-ARIA's pattern, in React's
// state so a change renders at once); a switch row toggles in place.

/** A row's line, the row's whole width; at least 44 px tall on touch screens. */
export const summaryRowLine = cva({
  base: "flex w-full items-center gap-3 px-3 py-2.5 text-left pointer-coarse:min-h-14",
  variants: {
    // What the line is: a button (with no hover of its own while its row is open, the row's block
    // showing it), the label of a switch (its input, visually hidden, focused inside it), or text.
    interactive: {
      button:
        "cursor-pointer hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      open: "cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      switch:
        "relative cursor-pointer hover:bg-accent has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
      none: "",
    },
  },
  defaultVariants: { interactive: "none" },
});

/** The icon's tile, in primary while its row is open; in the destructive color for a danger row. */
export const summaryRowIcon = cva({
  base: "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
  variants: {
    open: {
      true: "",
      false: "",
    },
    tone: { default: "", danger: "bg-destructive/10 text-destructive" },
  },
  compoundVariants: [
    { variants: { tone: "default", open: true }, className: "bg-primary/10 text-primary" },
    { variants: { tone: "default", open: false }, className: "bg-muted text-muted-foreground" },
  ],
  defaultVariants: { open: false, tone: "default" },
});

/** A row's title, whole on its line; in the destructive color for a danger row. */
export const summaryRowTitle = cva({
  base: "shrink-0 text-sm font-medium whitespace-nowrap",
  variants: { tone: { default: "", danger: "text-destructive" } },
  defaultVariants: { tone: "default" },
});

/** What a row's controls do: `danger` destroys something. */
type RowTone = "default" | "danger";

/** A row, apart from the one above. */
export const SUMMARY_ROW = "border-t border-border first:border-t-0";

/**
 * A row's line and, while open, its controls, as one block: open, the whole row is recessed (the
 * page's color), so the controls read as the row's without a frame of their own, and their own
 * fills and borders still stand out on it.
 */
export const summaryRowBlock = cva({
  base: "transition-colors",
  variants: { open: { true: "bg-background", false: "" } },
  defaultVariants: { open: false },
});

export const summaryRowChevron = cva({
  base: "shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
  variants: { open: { true: "rotate-90", false: "" } },
  defaultVariants: { open: false },
});

/**
 * A row's summary, filling the line up to its end (empty, it pushes the chevron or switch there),
 * cut short where the line has no room for it all.
 */
const SUMMARY = "min-w-0 flex-1 truncate text-right text-sm text-muted-foreground";

/** The icon, name and summary every row shows on its line. */
function RowText({
  icon,
  title,
  summary,
  open = false,
  tone,
}: {
  icon: ReactNode;
  title: ReactNode;
  summary?: ReactNode;
  open?: boolean;
  tone?: RowTone;
}) {
  return (
    <>
      <span aria-hidden className={summaryRowIcon({ open, tone })}>
        {icon}
      </span>
      <span className={summaryRowTitle({ tone })}>{title}</span>
      <span className={SUMMARY}>{summary}</span>
    </>
  );
}

type OpenRow = { open: string | null; setOpen: (open: string | null) => void };

const OpenRowContext = createContext<OpenRow | null>(null);

/**
 * The rows, of which at most one is open: all closed at first, or the one `open` names when the
 * caller holds which (with `onOpenChange`), e.g. to open one from elsewhere on the page.
 */
export function SummaryRows({
  open: controlled,
  onOpenChange,
  children,
  className,
}: {
  open?: string | null;
  onOpenChange?: (open: string | null) => void;
  children: ReactNode;
  className?: string;
}) {
  const [own, setOwn] = useState<string | null>(null);
  const open = controlled === undefined ? own : controlled;
  const setOpen = onOpenChange ?? setOwn;
  return (
    <OpenRowContext value={{ open, setOpen }}>
      <div className={cx("flex flex-col", className)}>{children}</div>
    </OpenRowContext>
  );
}

/**
 * A row whose line opens its controls below it, closing the row open before; `value` names it
 * among the rows. The line is a disclosure button, named by its title and summary; a closed
 * row's controls slide shut (`Reveal`) and leave the page. A control that leaves while focused
 * (a form closing as its change is made) hands focus to the line, never to the body.
 */
export function SummaryRow({
  value,
  icon,
  title,
  summary,
  tone,
  children,
}: {
  value: string;
  icon: ReactNode;
  title: ReactNode;
  summary?: ReactNode;
  /** Danger: its controls destroy something, so its icon and title show in that color. */
  tone?: RowTone;
  children: ReactNode;
}) {
  const rows = use(OpenRowContext);
  if (!rows) throw new Error("A SummaryRow belongs in SummaryRows, which opens it.");
  const { open: openRow, setOpen } = rows;
  const open = openRow === value;
  const contentId = useId();
  const lineRef = useRef<HTMLButtonElement>(null);
  const keepsFocus = useFocusFallback(() => lineRef.current);
  return (
    <div className={SUMMARY_ROW} {...keepsFocus}>
      <div className={summaryRowBlock({ open })}>
        <button
          ref={lineRef}
          type="button"
          data-summary-row={value}
          aria-expanded={open}
          aria-controls={open ? contentId : undefined}
          onClick={() => setOpen(open ? null : value)}
          className={summaryRowLine({ interactive: open ? "open" : "button" })}
        >
          <RowText icon={icon} title={title} summary={summary} open={open} tone={tone} />
          <span className={summaryRowChevron({ open })}>
            <ChevronRightIcon />
          </span>
        </button>
        <Reveal open={open}>
          <div id={contentId} className="flex flex-col gap-3 px-3.5 pb-3.5">
            {children}
          </div>
        </Reveal>
      </div>
    </div>
  );
}

/** A row that only shows a state, with nothing to open or change. */
export function SummaryInfoRow({
  icon,
  title,
  summary,
}: {
  icon: ReactNode;
  title: ReactNode;
  summary?: ReactNode;
}) {
  return (
    <div className={SUMMARY_ROW}>
      <div className={summaryRowLine()}>
        <RowText icon={icon} title={title} summary={summary} />
      </div>
    </div>
  );
}

/**
 * A row that is one on/off setting: its whole line toggles the switch at its end. `data-*`
 * attributes go on the row, to find it by.
 */
export function SummarySwitchRow({
  checked,
  onCheckedChange,
  icon,
  title,
  summary,
  description,
  ...data
}: {
  [attribute: `data-${string}`]: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  icon: ReactNode;
  title: ReactNode;
  /** Its state or what it does, before the switch; read with the switch unless described. */
  summary?: string;
  /** What turning it on does, read with the switch where the summary doesn't say. */
  description?: string;
}) {
  const summaryId = useId();
  const descriptionId = useId();
  return (
    <div className={SUMMARY_ROW} {...data}>
      <ArkSwitch.Root
        checked={checked}
        onCheckedChange={(details) => onCheckedChange(details.checked)}
        className={summaryRowLine({ interactive: "switch" })}
      >
        <span aria-hidden className={summaryRowIcon()}>
          {icon}
        </span>
        <ArkSwitch.Label className={summaryRowTitle()}>{title}</ArkSwitch.Label>
        <span id={summaryId} className={SUMMARY}>
          {summary}
        </span>
        <ArkSwitch.Control className={switchTrack({ checked })}>
          <ArkSwitch.Thumb className={switchThumb({ checked })} />
        </ArkSwitch.Control>
        {description && (
          <span id={descriptionId} hidden>
            {description}
          </span>
        )}
        <ArkSwitch.HiddenInput
          role="switch"
          aria-describedby={description ? descriptionId : summary ? summaryId : undefined}
        />
      </ArkSwitch.Root>
    </div>
  );
}
