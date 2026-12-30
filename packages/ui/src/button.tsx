import {
  Button as GomButton,
  buttonRecipe,
  type ButtonVariant as GomVariant,
} from "@lynstack/gom-react/button";
import { iconButtonRecipe, type IconButtonVariant } from "@lynstack/gom-react/icon-button";
import type { ComponentProps } from "react";

export { IconButton } from "@lynstack/gom-react/icon-button";
export { ToggleButton } from "@lynstack/gom-react/toggle-button";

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

const VARIANT = {
  default: "primary",
  secondary: "secondary",
  destructive: "destructive",
  outline: "outline",
  ghost: "ghost",
  active: "active",
  "destructive-outline": "destructive-outline",
  "destructive-ghost": "destructive-ghost",
  // gom's `warning` is a tint: on a warning's own tint its action needs an edge.
  warning: "outline",
  link: "link",
} as const satisfies Record<string, GomVariant>;

const SIZE = { default: "compact", sm: "sm", xs: "xs", md: "md", lg: "lg" } as const;

export type ButtonVariant = keyof typeof VARIANT;
export type ButtonSize = keyof typeof SIZE;

/** A button's classes, for a link that looks like one or the button that opens a panel. */
export function buttonVariants({
  variant = "default",
  size = "default",
  className,
}: {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  className?: string | undefined;
} = {}) {
  return buttonRecipe({ variant: VARIANT[variant], size: SIZE[size], className });
}

/** The same, for one that shows an icon alone. */
export function iconButtonVariants({
  variant = "ghost",
  size = "default",
  className,
}: {
  variant?: IconButtonVariant | undefined;
  size?: "default" | "xs" | undefined;
  className?: string | undefined;
} = {}) {
  return iconButtonRecipe({ variant, size: SIZE[size], className });
}

/** The size of an icon in a button: 14 px in `xs`, and an icon's own 16 px in the rest. */
export const buttonIcon = (size: ButtonSize) => (size === "xs" ? "size-3.5" : undefined);

/** gom's Button, by the app's names for its looks and sizes. */
export function Button({
  variant = "default",
  size = "default",
  ...props
}: Omit<ComponentProps<typeof GomButton>, "variant" | "size"> & {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
}) {
  return <GomButton {...props} variant={VARIANT[variant]} size={SIZE[size]} />;
}
