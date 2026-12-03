"use client";

import { useEffect, useRef, useState } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, TrashIcon } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";

/**
 * Delete clip, the panel's last control: asks first, in its place, what deleting does, with
 * Confirm delete and Cancel. The confirm takes focus as it opens; canceled (or Escape), the button
 * takes it back.
 */
export function DeleteClip({ onDelete }: { onDelete: () => void }) {
  const t = useMessages();
  const [asking, setAsking] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (asking) confirmRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      askRef.current?.focus();
    }
  }, [asking]);
  const cancel = () => {
    returnFocus.current = true;
    setAsking(false);
  };
  const cancels = useCancelOnEscape(cancel);

  if (!asking) {
    return (
      <Button
        ref={askRef}
        variant="destructive-outline"
        size="lg"
        shape="large"
        className="w-full"
        onClick={() => setAsking(true)}
      >
        <TrashIcon />
        {t.clip.editor.delete}
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-label={t.clip.editor.delete}
      className="flex flex-col gap-2 rounded-xl border border-destructive/60 p-3 text-sm"
      {...cancels}
    >
      <p>{t.clip.editor.deleteConfirm}</p>
      <Button ref={confirmRef} variant="destructive" shape="large" onClick={onDelete}>
        {t.clip.editor.confirmDelete}
      </Button>
      <Button variant="ghost" onClick={cancel}>
        {t.common.cancel}
      </Button>
    </div>
  );
}
