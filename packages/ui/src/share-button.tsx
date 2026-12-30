"use client";

import { ShareIcon } from "@lynstack/gom-react/icons/share";
import { useSyncExternalStore } from "react";
import { Button } from "./button.tsx";

const noSubscribe = () => () => {};

/** The system share sheet (phones, some desktops). Renders nothing where it isn't available. */
export function ShareButton({
  url,
  title,
  label,
  className,
}: {
  url: string;
  title: string;
  label: string;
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
      className={className}
      onClick={() => {
        navigator.share({ url, title }).catch(() => {
          // Dismissing the share sheet rejects; nothing to report.
        });
      }}
    >
      <ShareIcon />
      {label}
    </Button>
  );
}
