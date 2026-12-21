"use client";

import { useEffect, useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, Spinner } from "#/shared/ui";
import { useBlockedReason } from "./blocked-reason";
import { useCancelOnEscape } from "./cancel-on-escape";
import { draftKey, usePanelDraft, usePanelWork } from "./panel-drafts";
import { PANEL_ROW } from "./panel-rows";

/**
 * Turns encryption off, a quiet action last in the encryption row, after a confirm that says the
 * server will then store the clip as plaintext; refocuses its button when the confirm is canceled.
 */
export function RemoveEncryption({
  disabledReason,
  renewsLinks,
  onDisable,
}: {
  /** When set, encryption can't be turned off right now; shown as the reason. */
  disabledReason: string | null;
  /** Whether the clip holds a link, each of which turning encryption off gives a new one. */
  renewsLinks: boolean;
  /** Resolves whether encryption was turned off; on failure the confirm stays open. */
  onDisable: () => Promise<boolean>;
}) {
  const m = useMessages();
  const t = m.clip.encryption;
  const [open, setOpen] = usePanelDraft(draftKey(PANEL_ROW.encryption, "remove.open"), false);
  const [busy, send] = usePanelWork(draftKey(PANEL_ROW.encryption, "remove.busy"));
  const buttonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const blocked = useBlockedReason(disabledReason, open, () => setOpen(false));

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [open]);

  const close = () => {
    restoreFocus.current = true;
    setOpen(false);
  };
  const cancelsConfirm = useCancelOnEscape(close);

  if (blocked.element) return blocked.element;
  if (!open) {
    return (
      <div className="flex items-center gap-3">
        <span className="flex-1 text-xs text-muted-foreground">{t.removeHint}</span>
        <Button
          ref={buttonRef}
          variant="destructive-ghost"
          size="sm"
          onClick={() => {
            setOpen(true);
            blocked.clear();
          }}
        >
          {t.remove}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm" role="group" {...cancelsConfirm}>
      <p>
        {t.removeConfirm}
        {renewsLinks && ` ${t.linksRenewed}`}
      </p>
      <div className="flex gap-2">
        <Button
          variant="destructive"
          size="sm"
          busy={busy}
          onClick={() =>
            send(async () => {
              if (await onDisable()) setOpen(false);
            })
          }
        >
          {busy && <Spinner />}
          {t.removeShort}
        </Button>
        <Button variant="secondary" size="sm" busy={busy} onClick={close}>
          {m.common.cancel}
        </Button>
      </div>
    </div>
  );
}
