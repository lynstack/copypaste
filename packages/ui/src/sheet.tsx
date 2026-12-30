"use client";

import { Sheet as GomSheet, SheetBody } from "@lynstack/gom-react/sheet";
import { useState, type ReactNode } from "react";

type SheetOptions = {
  open?: boolean;
  onOpenChange?: (details: { open: boolean }) => void;
  initialFocusEl?: () => HTMLElement | null;
  finalFocusEl?: () => HTMLElement | null;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
};
export type SheetState = SheetOptions & { open: boolean; setOpen: (open: boolean) => void };

/** Whether a sheet is open, for the button that opens it and the sheet itself. */
export function useSheet(options: SheetOptions = {}): SheetState {
  const [own, setOwn] = useState(false);
  const open = options.open ?? own;
  return {
    ...options,
    open,
    setOpen: (next) => {
      if (next === open) return;
      setOwn(next);
      options.onOpenChange?.({ open: next });
    },
  };
}

export function Sheet({
  value,
  children,
  ...props
}: {
  value: SheetState;
  title: ReactNode;
  closeLabel: string;
  children: ReactNode;
}) {
  return (
    <GomSheet
      {...props}
      open={value.open}
      onOpenChange={value.setOpen}
      initialFocus={value.initialFocusEl}
      finalFocus={value.finalFocusEl}
      onEscapeKeyDown={value.onEscapeKeyDown}
    >
      <SheetBody>{children}</SheetBody>
    </GomSheet>
  );
}
