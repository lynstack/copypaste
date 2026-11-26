import { cva } from "@lynstack/class-recipe";

/** A field's type size: 16 px on touch screens, where iOS zooms into a field with smaller text. */
export const fieldText = "text-sm pointer-coarse:text-base";

/** A text field's or select's classes. */
export const inputVariants = cva({
  base: `rounded-lg border border-input bg-card pl-3 ${fieldText} text-foreground outline-none focus:border-ring pointer-coarse:min-h-11`,
  variants: {
    size: { default: "w-full py-2", compact: "w-auto py-1.5" },
    // Room on the right for a button inside the field.
    trailing: { true: "pr-10", false: "pr-3" },
  },
  defaultVariants: { size: "default", trailing: false },
});
