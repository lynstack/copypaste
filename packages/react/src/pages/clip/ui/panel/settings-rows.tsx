"use client";

import {
  createContext,
  use,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { Accordion, AccordionItem, useFocusFallback } from "#/shared/ui";
import { settingsRow } from "./cross-lg";

const OpenRowContext = createContext<string | null>(null);

/**
 * The settings sheet's rows in a card (gom's Accordion), of which at most one is open: the one
 * `openRow` names, which may be a row of another card. Holds `SettingsRow`s and gom's
 * `AccordionSwitch`es.
 */
export function SettingsRows({
  openRow,
  onOpenRowChange,
  children,
}: {
  openRow: string | null;
  onOpenRowChange: (row: string | null) => void;
  children: ReactNode;
}) {
  return (
    <OpenRowContext value={openRow}>
      <Accordion
        variant="card"
        single
        value={openRow === null ? [] : [openRow]}
        onValueChange={([row]) => onOpenRowChange(row ?? null)}
      >
        {children}
      </Accordion>
    </OpenRowContext>
  );
}

/**
 * Whether an item's content belongs on the page, gom keeping a closed item's: while `open`, and
 * until the region around `body` has slid shut, which gom then hides. Content that holds focus
 * leaves at once, so `useFocusFallback` sees it go.
 */
function useShownUntilShut(open: boolean, body: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    const region = body.current?.closest<HTMLElement>("[role=region]");
    if (open || !region) return;
    const leaveOnceShut = () => {
      if (region.hidden || region.contains(document.activeElement)) setShown(false);
    };
    leaveOnceShut();
    const hiding = new MutationObserver(leaveOnceShut);
    hiding.observe(region, { attributeFilter: ["hidden"] });
    return () => hiding.disconnect();
  }, [open, body]);
  return open || shown;
}

/**
 * A row that opens a setting's controls below its line. They are on the page only while it is
 * open, and until it has slid shut: a form's drafts end as it leaves (`usePanelDraft`). A control
 * that leaves while focused (a form closing as its change is made) hands focus to the line, never
 * to the body.
 */
export function SettingsRow({
  value,
  children,
  ...row
}: Pick<ComponentProps<typeof AccordionItem>, "title" | "icon" | "detail" | "variant"> & {
  /** The setting's, a `PANEL_ROW`. */
  value: string;
  children: ReactNode;
}) {
  const open = use(OpenRowContext) === value;
  const lineRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keepsFocus = useFocusFallback(() => lineRef.current);
  const shown = useShownUntilShut(open, bodyRef);
  return (
    <AccordionItem {...row} {...settingsRow(value)} ref={lineRef} value={value}>
      {shown && (
        <div ref={bodyRef} inert={!open} className="flex flex-col gap-3" {...keepsFocus}>
          {children}
        </div>
      )}
    </AccordionItem>
  );
}
