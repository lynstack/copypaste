"use client";

import { Dialog, type UseDialogReturn } from "@ark-ui/react/dialog";
import { Portal } from "@ark-ui/react/portal";
import { cva } from "@lynstack/class-recipe";
import { useState, type ReactNode, type Ref } from "react";
import { buttonVariants } from "./button.tsx";
import { XIcon } from "./icons.tsx";
import { OVERLAY_LAYER } from "./layers.ts";

export { useDialog as useSheet } from "@ark-ui/react/dialog";

// Ark (zag) keeps a part on the page until its closing animation ends: each part animates by its
// state's attribute, selected with its scope and part, as Ark v6 keeps them.
const BACKDROP_MOTION =
  "[&[data-scope=dialog][data-part=backdrop][data-state=open]]:animate-fade-in [&[data-scope=dialog][data-part=backdrop][data-state=closed]]:animate-fade-out";
const CONTENT_MOTION =
  "[&[data-scope=dialog][data-part=content][data-state=open]]:animate-sheet-in [&[data-scope=dialog][data-part=content][data-state=closed]]:animate-sheet-out";

/** The sheet's top line, which stays while its body scrolls: edged and shadowed once it has. */
export const sheetHeader = cva({
  base: "flex min-h-14 shrink-0 items-center justify-between gap-2 border-b pt-2 pr-2 pb-1 pl-4 [transition:box-shadow_150ms,border-color_150ms]",
  variants: {
    scrolled: { true: "border-border shadow-sm", false: "border-transparent shadow-none" },
  },
});

/**
 * A modal sheet along the bottom of the screen, for phones, sliding up as it opens and down as it
 * closes: its title and a close button on a line that stays, then `children`, scrolling past 85%
 * of the screen's height under that line, which shows an edge once they have. `value` is
 * `useSheet()`'s, so the caller opens it (`value.setOpen(true)`) and sets where focus goes; Ark
 * (zag) keeps the page behind it inert, closes it on Escape or a press outside, and gives focus
 * back to what held it.
 */
export function Sheet({
  value,
  title,
  closeLabel,
  closeRef,
  children,
}: {
  value: UseDialogReturn;
  title: ReactNode;
  closeLabel: string;
  /** The close button, for a caller that focuses it first. */
  closeRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <Dialog.RootProvider value={value} lazyMount unmountOnExit>
      <Portal>
        <Dialog.Backdrop className={`fixed inset-0 bg-scrim ${OVERLAY_LAYER} ${BACKDROP_MOTION}`} />
        <Dialog.Positioner className={`fixed inset-x-0 bottom-0 flex ${OVERLAY_LAYER}`}>
          <Dialog.Content
            className={`flex max-h-[85dvh] w-full flex-col rounded-t-2xl border-t border-border bg-popover text-popover-foreground shadow-lg outline-none ${CONTENT_MOTION}`}
          >
            <SheetLayout title={title} closeLabel={closeLabel} closeRef={closeRef}>
              {children}
            </SheetLayout>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.RootProvider>
  );
}

/**
 * The sheet's title line and its scrolling body, mounted afresh each time it opens, so it opens
 * with no edge under its title.
 */
function SheetLayout({
  title,
  closeLabel,
  closeRef,
  children,
}: {
  title: ReactNode;
  closeLabel: string;
  closeRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  const [scrolled, setScrolled] = useState(false);
  return (
    <>
      <div className={sheetHeader({ scrolled })}>
        <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
        <Dialog.CloseTrigger
          ref={closeRef}
          aria-label={closeLabel}
          className={buttonVariants({ variant: "ghost", size: "icon" })}
        >
          <XIcon />
        </Dialog.CloseTrigger>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
      >
        {children}
      </div>
    </>
  );
}
