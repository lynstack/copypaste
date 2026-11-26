import { cva, type VariantsOf } from "@lynstack/class-recipe";
import type { ComponentProps } from "react";

/** A badge's classes; `asButton` for a button that looks like one. */
export const badgeVariants = cva({
  base: "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap",
  variants: {
    // Status reads as colored text on an outline, not a filled pill, so a row of them stays calm.
    variant: {
      default: "border-primary/40 text-primary",
      secondary: "border-transparent bg-secondary text-secondary-foreground",
      destructive: "border-destructive/40 text-destructive",
      outline: "border-input",
      muted: "border-input text-muted-foreground",
    },
    // A badge that is a button: it shows hover, and is a 44 px target on touch screens.
    asButton: {
      true: "transition-colors hover:bg-accent hover:text-accent-foreground pointer-coarse:min-h-11",
      false: "",
    },
  },
  defaultVariants: { variant: "default", asButton: false },
});

type BadgeVariants = VariantsOf<typeof badgeVariants>;

export function Badge({
  variant,
  className,
  ...props
}: ComponentProps<"span"> & Omit<BadgeVariants, "asButton">) {
  return <span className={badgeVariants({ variant, className })} {...props} />;
}
