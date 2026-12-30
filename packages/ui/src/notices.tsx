"use client";

import { toast, Toaster } from "@lynstack/gom-react/toast";
import { useEffect, type ReactNode } from "react";

/** What a toast says: an error, which stays until it is closed, or news, which leaves by itself. */
export type Notice = { id: number; tone: "error" | "info"; text: ReactNode };

/**
 * Hands each of `notices` over to gom's toasts, which show and announce it over whatever the page
 * holds, a sheet too, and tells `onShown`: from then on the toast is gom's. `label` names the
 * region they stand in, `closeLabel` each one's button, `clearLabel` the one that closes them all.
 */
export function Notices({
  notices,
  onShown,
  raised = false,
  ...labels
}: {
  notices: readonly Notice[];
  onShown: (id: number) => void;
  label: string;
  closeLabel: string;
  clearLabel: string;
  /** Clear of the bar the page keeps at its bottom below `lg`. */
  raised?: boolean;
}) {
  useEffect(() => {
    for (const { id, tone, text } of notices) {
      toast({
        id: `notice-${id}`,
        title: text,
        variant: tone === "error" ? "destructive" : "neutral",
      });
      onShown(id);
    }
  }, [notices, onShown]);
  return (
    <Toaster
      {...labels}
      placement="bottom"
      className={raised ? "max-lg:mb-[calc(4rem+env(safe-area-inset-bottom))]" : undefined}
    />
  );
}
