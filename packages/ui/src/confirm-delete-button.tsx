"use client";

import { useEffect, useState } from "react";
import { Button } from "./button.tsx";
import { TrashIcon } from "./icons.tsx";

/** How long the button waits for its second click before it disarms. */
export const CONFIRM_ARMED_MS = 4_000;

/** Delete button that asks for a second click; it disarms after `CONFIRM_ARMED_MS`. */
export function ConfirmDeleteButton({
  label,
  confirmLabel,
  onConfirm,
  size = "default",
  describedBy,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  size?: "default" | "sm";
  /** Id of the element naming what is deleted, when several such buttons share a screen. */
  describedBy?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_ARMED_MS);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <Button
      variant={armed ? "destructive" : "destructive-outline"}
      size={size}
      aria-describedby={describedBy}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
    >
      <TrashIcon />
      <span aria-live="polite">{armed ? confirmLabel : label}</span>
    </Button>
  );
}
