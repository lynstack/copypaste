"use client";

import { TrashIcon } from "@lynstack/gom-react/icons/trash";
import { useMessages } from "#/shared/i18n";
import { scrollToShow } from "#/shared/lib";
import { Button, Spinner } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";
import { findInSettings, panelPart } from "./cross-lg";
import { draftKey, usePanelWork } from "./panel-drafts";
import { PANEL_ROW } from "./panel-rows";
import { SettingsRow, SettingsRows } from "./settings-rows";

/**
 * The clip's deletion in flight, the sheet's Delete clip and the header's More alike: a draft, so
 * the screen crossing `lg` mid-delete leaves no idle button to press again.
 */
export const DELETING = draftKey(PANEL_ROW.delete, "busy");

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
  const asking = openRow === PANEL_ROW.delete;
  const cancel = () => {
    if (busy) return;
    // First, so the row slides shut: what holds focus leaves at once (`SettingsRow`).
    findInSettings({ owner: PANEL_ROW.delete, at: "line" })?.focus();
    onOpenRowChange(null);
  };
  const cancels = useCancelOnEscape(asking ? cancel : undefined);
  return (
    <div
      {...cancels}
      onAnimationEnd={(e) => {
        // The row's region has slid open, not something that moves inside it.
        const slid = e.target instanceof Element && e.target.getAttribute("role") === "region";
        if (asking && slid) scrollToShow(e.currentTarget, "nearest");
      }}
    >
      <SettingsRows
        openRow={openRow}
        onOpenRowChange={(row) => {
          if (!busy) onOpenRowChange(row);
        }}
      >
        <SettingsRow
          value={PANEL_ROW.delete}
          variant="destructive"
          icon={<TrashIcon />}
          title={t.clip.editor.delete}
          detail={t.clip.editor.deleteFor}
        >
          <p>{t.clip.editor.deleteConfirm}</p>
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
        </SettingsRow>
      </SettingsRows>
    </div>
  );
}
