"use client";

import { TrashIcon } from "@lynstack/gom-react/icons/trash";
import { Spinner } from "@lynstack/gom-react/spinner";
import { useEffect, useState, useTransition } from "react";
import { Button, buttonIcon, type ButtonVariant } from "./button.tsx";

/** How long the button waits for its second click before it disarms. */
export const CONFIRM_ARMED_MS = 4_000;

/** How the button looks before its first click: bordered, or quiet beside other quiet actions. */
const UNARMED: Record<"outline" | "ghost", ButtonVariant> = {
  outline: "destructive-outline",
  ghost: "destructive-ghost",
};

/**
 * Delete button that asks for a second click, filled while it waits; it disarms after
 * `CONFIRM_ARMED_MS`, and once confirmed. While a promise `onConfirm` returned is pending it is
 * busy and shows a spinner, so one confirm deletes once. `onConfirm` reports its own failure:
 * a rejection reaches the error boundary.
 */
export function ConfirmDeleteButton({
  label,
  confirmLabel,
  onConfirm,
  size = "default",
  look = "outline",
  describedBy,
  className,
  labelClassName,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void | Promise<unknown>;
  size?: "default" | "sm" | "xs";
  look?: keyof typeof UNARMED;
  /** Id of the element naming what is deleted, when several such buttons share a screen. */
  describedBy?: string;
  /** Layout classes, such as its width. */
  className?: string;
  /** Classes of its words, such as `sr-only` where it shows its icon alone; still read. */
  labelClassName?: string;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, startTransition] = useTransition();
  const confirm = () => {
    setArmed(false);
    startTransition(async () => {
      await onConfirm();
    });
  };
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_ARMED_MS);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <Button
      variant={armed ? "destructive" : UNARMED[look]}
      size={size}
      className={className}
      aria-describedby={describedBy}
      busy={busy}
      onClick={() => (armed ? confirm() : setArmed(true))}
    >
      {busy ? <Spinner /> : <TrashIcon className={buttonIcon(size)} />}
      <span aria-live="polite" className={labelClassName}>
        {armed ? confirmLabel : label}
      </span>
    </Button>
  );
}
