"use client";

import { cva } from "@lynstack/class-recipe";
import { SplitButton, type SplitButtonProps } from "@lynstack/gom-react/split-button";
import { useEffect, useState, type ReactNode } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "./button.tsx";
import { AlertIcon, CheckIcon } from "./icons.tsx";

export const copyLabel = cva({
  // Read by screen readers either way, and announced when it changes.
  variants: { shown: { always: "", "from-xl": "max-xl:sr-only" } },
  defaultVariants: { shown: "always" },
});

type CopyProps = {
  label: string;
  copiedLabel: string;
  failedLabel: string;
  value: string;
  icon: ReactNode;
  /** "from-xl" shows only the icon below `xl`, for a toolbar a long label would wrap. */
  labelShown?: "always" | "from-xl";
};

/**
 * What a button that copies `value` to the clipboard does and shows: `copiedLabel` for a moment
 * once it is there, `failedLabel` when the clipboard refused it.
 */
function useCopy({ label, copiedLabel, failedLabel, value, icon, labelShown }: CopyProps) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return;
    const id = setTimeout(() => setResult(null), result === "copied" ? 1500 : 4000);
    return () => clearTimeout(id);
  }, [result]);
  return {
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(value);
        setResult("copied");
      } catch {
        // Permission denied or an insecure context: say so instead of failing silently.
        setResult("failed");
      }
    },
    children: (
      <>
        {result === "copied" ? <CheckIcon /> : result === "failed" ? <AlertIcon /> : icon}
        <span aria-live="polite" className={copyLabel({ shown: labelShown })}>
          {result === "copied" ? copiedLabel : result === "failed" ? failedLabel : label}
        </span>
      </>
    ),
  };
}

/** Copies `value` to the clipboard and briefly shows whether it worked. */
export function CopyButton({
  variant = "secondary",
  size,
  className,
  ...copy
}: CopyProps & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return <Button variant={variant} size={size} className={className} {...useCopy(copy)} />;
}

/** A CopyButton joined to gom's second button, which opens what `more` returns. */
export function CopySplitButton({
  more,
  moreLabel,
  className,
  ...copy
}: CopyProps & Pick<SplitButtonProps, "more" | "moreLabel" | "className">) {
  return (
    <SplitButton
      variant="primary"
      size="compact"
      more={more}
      moreLabel={moreLabel}
      className={className}
      {...useCopy(copy)}
    />
  );
}
