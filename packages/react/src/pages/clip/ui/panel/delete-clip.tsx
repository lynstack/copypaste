"use client";

import { TrashIcon } from "@lynstack/gom-react/icons/trash";
import { useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { scrollToShow } from "#/shared/lib";
import { Button, Spinner, SummaryRow, SummaryRows } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";
import { panelPart } from "./cross-lg";
import { draftKey, usePanelWork } from "./panel-drafts";
import { PANEL_ROW } from "./panel-rows";

/**
 * The clip's deletion in flight, the sheet's Delete clip and the header's More alike: a draft, so
 * the screen crossing `lg` mid-delete leaves no idle button to press again.
 */
export const DELETING = draftKey(PANEL_ROW.delete, "busy");

/** The property whose transition ends as a row has slid open (`reveal`). */
const REVEALED_BY = "grid-template-rows";

/**
 * Delete clip, the settings sheet's last row, in a card of its own: it opens as the rows above
 * do, at most one of them all (`openRow`), on what deleting does, with Cancel and Delete clip,
 * then scrolls into view, as it is the last thing in the sheet. Canceled (Cancel, or Escape
 * anywhere in it), it closes and its line takes focus. While `onDelete`'s
 * promise is pending both buttons are busy and the row stays as it is, so one confirm deletes
 * once; not deleted after all, it stays open to answer again.
 */
export function DeleteClip({
  onDelete,
  openRow,
  onOpenRowChange,
}: {
  onDelete: () => Promise<unknown>;
  /** The panel's open row (`PANEL_ROW`), this one or another; null: none. */
  openRow: string | null;
  onOpenRowChange: (open: string | null) => void;
}) {
  const t = useMessages();
  const [busy, send] = usePanelWork(DELETING);
  const rowRef = useRef<HTMLDivElement>(null);
  const asking = openRow === PANEL_ROW.delete;
  const cancel = () => {
    if (busy) return;
    // First, so the row slides shut: one that holds focus leaves at once (`Reveal`).
    rowRef.current?.querySelector<HTMLElement>("[data-summary-row]")?.focus();
    onOpenRowChange(null);
  };
  const cancels = useCancelOnEscape(asking ? cancel : undefined);
  return (
    <div {...cancels}>
      <div
        ref={rowRef}
        onTransitionEnd={(e) => {
          if (asking && e.propertyName === REVEALED_BY) scrollToShow(e.currentTarget, "nearest");
        }}
      >
        <SummaryRows
          open={openRow}
          onOpenChange={(open) => {
            if (!busy) onOpenRowChange(open);
          }}
          className="overflow-hidden rounded-2xl border border-border bg-card"
        >
          <SummaryRow
            value={PANEL_ROW.delete}
            tone="danger"
            icon={<TrashIcon />}
            title={t.clip.editor.delete}
            summary={t.clip.editor.deleteFor}
          >
            <p className="text-sm">{t.clip.editor.deleteConfirm}</p>
            <div className="grid grid-cols-2 gap-2" {...panelPart(PANEL_ROW.delete)}>
              <Button variant="secondary" busy={busy} onClick={cancel}>
                {t.common.cancel}
              </Button>
              <Button
                variant="destructive"
                busy={busy}
                onClick={() =>
                  send(async () => {
                    await onDelete();
                  })
                }
              >
                {busy ? <Spinner /> : <TrashIcon />}
                {t.clip.editor.delete}
              </Button>
            </div>
          </SummaryRow>
        </SummaryRows>
      </div>
    </div>
  );
}
