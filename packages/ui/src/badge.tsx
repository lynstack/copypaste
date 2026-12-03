import { cva, type VariantsOf } from "@lynstack/class-recipe";
import type { ComponentProps } from "react";
import { CONTROL_HEIGHT, PRESSABLE } from "./button.tsx";

/** A badge's classes; `asButton` for a button that looks like one. */
export const badgeVariants = cva({
  base: "inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap",
  variants: {
    // Chip: as tall as the buttons in a row of chips (`buttonVariants`' `size: "chip"`).
    size: { default: "px-2.5 py-1 text-xs", chip: `${CONTROL_HEIGHT.chip} min-w-0 px-3 text-sm` },
    // Status reads as colored text on an outline, not a filled pill, so a row of them stays calm.
    variant: {
      default: "border-primary/40 text-primary",
      secondary: "border-transparent bg-secondary text-secondary-foreground",
      destructive: "border-destructive/40 text-destructive",
      outline: "border-input",
      muted: "border-input text-muted-foreground",
      // Filled, unlike the others: something to notice, not a calm status.
      warning: "border-warning-border bg-warning text-warning-foreground",
      // Something running as it should (live sync): filled, so it is seen, in its own color.
      success: "border-success-border bg-success text-success-foreground",
    },
    // A badge that is a button: it shows hover, and is a 44 px target on touch screens.
    asButton: {
      true: `${PRESSABLE} hover:opacity-85 pointer-coarse:min-h-11`,
      false: "",
    },
  },
  defaultVariants: { variant: "default", size: "default", asButton: false },
});

type BadgeVariants = VariantsOf<typeof badgeVariants>;

export function Badge({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"span"> & Omit<BadgeVariants, "asButton">) {
  return <span className={badgeVariants({ variant, size, className })} {...props} />;
}
