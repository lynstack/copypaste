import { cva } from "@lynstack/class-recipe";

/** A loading placeholder's classes; the caller sets its size. */
export const skeletonVariants = cva({
  base: "animate-pulse bg-border/70",
  variants: { shape: { block: "rounded-lg", pill: "rounded-full" } },
  defaultVariants: { shape: "block" },
});
