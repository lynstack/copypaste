import { Badge as GomBadge, badgeRecipe } from "@lynstack/gom-react/badge";
import { buttonRecipe } from "@lynstack/gom-react/button";
import type { ComponentProps } from "react";

const VARIANT = {
  default: "primary",
  destructive: "destructive",
  outline: "neutral",
  warning: "warning",
  success: "success",
} as const;
type BadgeVariant = keyof typeof VARIANT;

/** A badge's classes, for an element of the app's own. */
export function badgeVariants({
  variant = "default",
  className,
}: { variant?: BadgeVariant; className?: string } = {}) {
  return badgeRecipe({ variant: VARIANT[variant], outlined: true, className });
}

/** The classes of a button that shows a state and opens more on it, by that state's color. */
export function statusButtonVariants({
  variant,
  size = "xs",
  className,
}: {
  variant: "warning" | "success";
  /** "md", 40 px tall, in a phone's line, where it is pressed by touch. */
  size?: "xs" | "compact" | "md";
  className?: string;
}) {
  return buttonRecipe({ variant, size, className });
}

/** gom's Badge with an edge, as the app shows every one, by the app's names for its looks. */
export function Badge({
  variant = "default",
  ...props
}: Omit<ComponentProps<typeof GomBadge>, "variant" | "outlined"> & { variant?: BadgeVariant }) {
  return <GomBadge {...props} variant={VARIANT[variant]} outlined />;
}
