"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, Spinner, TrashIcon } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";

/**
 * One of Delete clip's two faces, stacked in one place: the one shown fades in, the other out and
 * out of reach (inert, and hidden from screen readers where inert isn't known), so asking moves
 * nothing around it.
 */
export const deleteFace = cva({
  base: "[grid-area:1/1] [transition:opacity_150ms_ease-out]",
  variants: { shown: { true: "opacity-100", false: "pointer-events-none opacity-0" } },
});

/**
 * Delete clip, the panel's last control: asks first, in its own place and at its own height, what
 * deleting does, with Cancel and Delete. Delete takes focus as the question shows; canceled
 * (Cancel or Escape), the button takes it back. While `onDelete`'s promise is pending Cancel and
 * Delete are busy, so one confirm deletes once.
 */
export function DeleteClip({ onDelete }: { onDelete: () => Promise<unknown> }) {
  const t = useMessages();
  const questionId = useId();
  const [asking, setAsking] = useState(false);
  const [busy, startTransition] = useTransition();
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

  return (
    <div className="grid">
      <Button
        ref={askRef}
        variant="destructive-outline"
        size="lg"
        shape="large"
        className={deleteFace({ shown: !asking, className: "w-full" })}
        inert={asking}
        aria-hidden={asking || undefined}
        onClick={() => setAsking(true)}
      >
        <TrashIcon />
        {t.clip.editor.delete}
      </Button>
      <div
        role="group"
        aria-labelledby={questionId}
        className={deleteFace({
          shown: asking,
          className:
            "flex min-h-12 items-center gap-1.5 rounded-xl border border-destructive/60 pr-1.5 pl-4",
        })}
        inert={!asking}
        aria-hidden={!asking || undefined}
        {...cancels}
      >
        <p id={questionId} className="min-w-0 flex-1 truncate text-sm font-medium text-destructive">
          {t.clip.editor.deleteConfirm}
        </p>
        <Button variant="ghost" size="sm" busy={busy} onClick={cancel}>
          {t.common.cancel}
        </Button>
        <Button
          ref={confirmRef}
          variant="destructive"
          size="sm"
          shape="large"
          aria-describedby={questionId}
          busy={busy}
          onClick={() =>
            startTransition(async () => {
              await onDelete();
            })
          }
        >
          {busy ? <Spinner /> : <TrashIcon />}
          {t.clip.editor.confirmDelete}
        </Button>
      </div>
    </div>
  );
}
