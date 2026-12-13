import { cva, type VariantsOf } from "@lynstack/class-recipe";
import type { ComponentProps, MouseEvent } from "react";

/** A control's least height, 44 px on touch screens; a placeholder for one takes it too. */
export const CONTROL_HEIGHT = {
  default: "min-h-9 pointer-coarse:min-h-11",
  xs: "min-h-7 pointer-coarse:min-h-11",
  /** A chip in a row of them (a button or a status), so the row's are all one height. */
  chip: "min-h-10 pointer-coarse:min-h-11",
} as const;

/**
 * A control that gives way under the press: it shrinks a little while held, as a physical button
 * would, unless the person asked for less motion. With its color transition, so the two run as one.
 */
export const PRESSABLE =
  "[transition:color_150ms,background-color_150ms,border-color_150ms,scale_120ms_ease-out] motion-safe:active:scale-97";

/** A button's classes, also for a link that looks like one. */
export const buttonVariants = cva({
  base: `inline-flex items-center justify-center gap-1.5 font-medium ${PRESSABLE} disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50`,
  variants: {
    // shadcn/ui's names, plus outlined and ghost forms of destructive for a delete that is still
    // to be confirmed and a failure the user can retry. A pressed toggle shows in primary (and,
    // when ghost, on a fill); its label or an icon must say so too, as color can't alone.
    // Secondary is the quiet button beside a primary one: a fill, no border, since its label
    // identifies it; outline is for a control that needs its edge seen.
    variant: {
      default: "bg-primary text-primary-foreground hover:bg-primary/90",
      secondary:
        "bg-secondary text-secondary-foreground hover:bg-secondary/70 aria-pressed:bg-primary aria-pressed:text-primary-foreground",
      destructive:
        "border border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90",
      outline:
        "border border-input bg-card hover:bg-accent hover:text-accent-foreground aria-pressed:border-primary/50 aria-pressed:text-primary",
      ghost:
        "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:bg-accent aria-pressed:text-primary",
      "destructive-outline":
        "border border-destructive/60 bg-transparent text-destructive hover:bg-destructive/10",
      "destructive-ghost": "text-destructive hover:bg-destructive/10",
      // A warning's action, on its warning: the warning's colors swapped.
      warning: "bg-warning-foreground text-warning hover:bg-warning-foreground/90",
      // An action that reads as a link: in primary, filled only on hover.
      link: "text-primary hover:bg-primary/10",
      // One of joined choices on a muted track (a view, a mode): the pressed one raised on a card.
      segment:
        "text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm",
    },
    // Each at least 44 px on touch screens. Extra-small buttons may shrink to truncate a label;
    // icon buttons never shrink below their size.
    size: {
      default: `${CONTROL_HEIGHT.default} px-3 py-1.5 text-sm`,
      sm: "min-h-8 px-2.5 py-1 text-sm pointer-coarse:min-h-11",
      xs: `${CONTROL_HEIGHT.xs} min-w-0 px-2 py-1 text-xs pointer-coarse:min-w-11`,
      icon: "size-9 shrink-0 pointer-coarse:size-11",
      "icon-xs": "size-7 shrink-0 text-xs pointer-coarse:size-11",
      // A chip in a row of chips and status badges (`badgeVariants`' `size: "chip"`).
      chip: `${CONTROL_HEIGHT.chip} px-3 py-1 text-sm`,
      // The main actions of a page or a bar, 48 px tall.
      lg: "min-h-12 px-4 py-2 text-[0.9375rem]",
    },
    // Its corners: a control's, a pill's (a chip), or a large button's.
    // Two buttons joined as one (a split button) take the start's corners and the end's.
    shape: {
      default: "rounded-md",
      pill: "rounded-full",
      large: "rounded-xl",
      joinedStart: "rounded-l-md",
      joinedEnd: "rounded-r-md",
    },
  },
  defaultVariants: { variant: "default", size: "default", shape: "default" },
});

type ButtonVariants = VariantsOf<typeof buttonVariants>;
export type ButtonVariant = NonNullable<ButtonVariants["variant"]>;
export type ButtonSize = NonNullable<ButtonVariants["size"]>;
export type ButtonShape = NonNullable<ButtonVariants["shape"]>;

/** Also keeps a submit button, pressed or by Enter in a field, from submitting its form. */
const ignorePress = (e: MouseEvent) => e.preventDefault();

/**
 * A `type="button"` unless told otherwise, so it never submits a form by accident. While `busy`
 * (its work, or the work of a button beside it, is in flight) it ignores every press and reads as
 * disabled, but keeps the focus `disabled` would drop.
 */
export function Button({
  variant,
  size,
  shape,
  className,
  type = "button",
  busy = false,
  onClick,
  ...props
}: ComponentProps<"button"> & ButtonVariants & { busy?: boolean }) {
  return (
    <button
      type={type}
      className={buttonVariants({ variant, size, shape, className })}
      {...props}
      {...(busy && { "aria-disabled": true })}
      onClick={busy ? ignorePress : onClick}
    />
  );
}
