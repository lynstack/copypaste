"use client";

import { useSyncExternalStore } from "react";
import { Button } from "./button.tsx";
import { ShareIcon } from "./icons.tsx";

const noSubscribe = () => () => {};

/** The system share sheet (phones, some desktops). Renders nothing where it isn't available. */
export function ShareButton({
  url,
  title,
  label,
  iconOnly = false,
  className,
}: {
  url: string;
  title: string;
  label: string;
  /** Its icon alone, `label` its name. */
  iconOnly?: boolean;
  className?: string;
}) {
  const canShare = useSyncExternalStore(
    noSubscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
  if (!canShare) return null;
  return (
    <Button
      variant="secondary"
      size={iconOnly ? "icon" : "default"}
      aria-label={iconOnly ? label : undefined}
      className={className}
      onClick={() => {
        navigator.share({ url, title }).catch(() => {
          // Dismissing the share sheet rejects; nothing to report.
        });
      }}
    >
      <ShareIcon />
      {!iconOnly && label}
    </Button>
  );
}
