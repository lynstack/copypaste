"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffect, useState, type ReactNode } from "react";
import { Button, type ButtonShape, type ButtonSize, type ButtonVariant } from "./button.tsx";
import { AlertIcon, CheckIcon } from "./icons.tsx";

export const copyLabel = cva({
  // Read by screen readers either way, and announced when it changes.
  variants: { shown: { always: "", "from-sm": "max-sm:sr-only", "from-xl": "max-xl:sr-only" } },
  defaultVariants: { shown: "always" },
});

/**
 * Copies `value` to the clipboard and briefly shows whether it worked: `copiedLabel` once it is
 * there, `failedLabel` when the clipboard refused it.
 */
export function CopyButton({
  label,
  copiedLabel,
  failedLabel,
  value,
  icon,
  variant = "secondary",
  size,
  shape,
  labelShown,
  className,
}: {
  label: string;
  copiedLabel: string;
  failedLabel: string;
  value: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  /**
   * "from-sm" shows only the icon on phones, and "from-xl" on all but wide screens, for a
   * toolbar a long label would wrap.
   */
  labelShown?: "always" | "from-sm" | "from-xl";
  className?: string;
}) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return;
    const id = setTimeout(() => setResult(null), result === "copied" ? 1500 : 4000);
    return () => clearTimeout(id);
  }, [result]);

  return (
    <Button
      variant={variant}
      size={size}
      shape={shape}
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setResult("copied");
        } catch {
          // Permission denied or an insecure context: say so instead of failing silently.
          setResult("failed");
        }
      }}
    >
      {result === "copied" ? <CheckIcon /> : result === "failed" ? <AlertIcon /> : icon}
      <span aria-live="polite" className={copyLabel({ shown: labelShown })}>
        {result === "copied" ? copiedLabel : result === "failed" ? failedLabel : label}
      </span>
    </Button>
  );
}
