import { cva } from "@lynstack/class-recipe";

/** A card's classes: a raised surface with a border that can show focus or a drop target. */
export const cardVariants = cva({
  base: "rounded-2xl border bg-card",
  variants: {
    // Only a border that changes fades, so a theme change repaints the page in one step.
    border: {
      plain: "border-border",
      focusable: "border-border transition-colors focus-within:border-primary",
      // Lit by its text field alone, not by the other controls in the card.
      editor: "border-border transition-colors has-[[contenteditable]:focus]:border-primary",
      active: "border-primary transition-colors",
    },
  },
  defaultVariants: { border: "plain" },
});
