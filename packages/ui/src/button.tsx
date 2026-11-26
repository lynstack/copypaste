import { cva, type VariantsOf } from "@lynstack/class-recipe";
import type { ComponentProps } from "react";

/** A control's least height, 44 px on touch screens; a placeholder for one takes it too. */
export const CONTROL_HEIGHT = {
  default: "min-h-9 pointer-coarse:min-h-11",
  xs: "min-h-7 pointer-coarse:min-h-11",
} as const;

/** A button's classes, also for a link that looks like one. */
export const buttonVariants = cva({
  base: "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  variants: {
    // shadcn/ui's names, plus outlined and ghost forms of destructive for a delete that is still
    // to be confirmed and a failure the user can retry. A pressed toggle shows in primary (and,
    // when ghost, on a fill); its label or an icon must say so too, as color can't alone.
    variant: {
      default: "bg-primary text-primary-foreground hover:bg-primary/90",
      destructive:
        "border border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90",
      outline:
        "border border-input bg-card hover:bg-accent hover:text-accent-foreground aria-pressed:border-primary/50 aria-pressed:text-primary",
      ghost:
        "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:bg-accent aria-pressed:text-primary",
      "destructive-outline": "border border-input bg-card text-destructive hover:bg-destructive/10",
      "destructive-ghost": "text-destructive hover:bg-destructive/10",
    },
    // Each at least 44 px on touch screens. Extra-small buttons may shrink to truncate a label;
    // icon buttons never shrink below their size.
    size: {
      default: `${CONTROL_HEIGHT.default} px-3 py-1.5 text-sm`,
      sm: "min-h-8 px-2.5 py-1 text-sm pointer-coarse:min-h-11",
      xs: `${CONTROL_HEIGHT.xs} min-w-0 px-2 py-1 text-xs pointer-coarse:min-w-11`,
      icon: "size-9 shrink-0 pointer-coarse:size-11",
      "icon-xs": "size-7 shrink-0 text-xs pointer-coarse:size-11",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});

type ButtonVariants = VariantsOf<typeof buttonVariants>;
export type ButtonVariant = NonNullable<ButtonVariants["variant"]>;
export type ButtonSize = NonNullable<ButtonVariants["size"]>;

/** A `type="button"` unless told otherwise, so it never submits a form by accident. */
export function Button({
  variant,
  size,
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & ButtonVariants) {
  return <button type={type} className={buttonVariants({ variant, size, className })} {...props} />;
}
