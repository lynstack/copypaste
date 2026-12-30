"use client";

import { cx } from "@lynstack/class-recipe";
import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { ChevronDownIcon } from "@lynstack/gom-react/icons/chevron-down";
import { PaperclipIcon } from "@lynstack/gom-react/icons/paperclip";
import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useEffect, useState, type RefObject } from "react";
import { formatPercent, useLocale, useMessages } from "#/shared/i18n";
import { Button } from "#/shared/ui";

/** What the jump to the files says of them: each a count or a share done, or null for none. */
export type FilesSummary = {
  /** Files the clip holds. */
  attached: number;
  /** How far the uploads in flight are, 0 to 1; null while none is. */
  uploading: number | null;
  /** How far the files moving straight to or from another device are, 0 to 1; null: none. */
  moving: number | null;
  /** Uploads and transfers that failed and wait to be seen. */
  failed: number;
};

/**
 * Whether `target` is on screen, from an observer of where it is; false where the browser has
 * none, which shows what would be hidden while it is.
 */
function useOnScreen(target: RefObject<HTMLElement | null>) {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(entry?.isIntersecting ?? false),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [target]);
  return onScreen;
}

/**
 * At the end of the line under the text: what the files card holds (`summary`), and a press that
 * scrolls to it and focuses its first heading. Hidden while the card is on screen, which says the
 * same, or while there is no card.
 */
export function FilesJump({
  target,
  summary,
}: {
  /** The files card; null while the page has none. */
  target: RefObject<HTMLElement | null>;
  summary: FilesSummary;
}) {
  const t = useMessages().clip.files;
  const { locale } = useLocale();
  const onScreen = useOnScreen(target);
  if (onScreen) return null;
  const { attached, uploading, moving, failed } = summary;
  const percent = (share: number) => formatPercent(Math.floor(share * 100), locale);
  const said = [
    failed > 0 && t.jumpFailed(failed),
    attached > 0 && t.jumpAttached(attached),
    uploading !== null && t.jumpUploading(percent(uploading)),
    moving !== null && t.jumpMoving(percent(moving)),
  ].filter((part) => part !== false);
  const busy = uploading !== null || moving !== null;
  return (
    <Button
      variant={failed > 0 ? "destructive-ghost" : busy ? "active" : "secondary"}
      size="xs"
      // Over the line's border, which its least height counts, so the line doesn't grow.
      className={cx("-my-px shrink-0", failed > 0 && "bg-destructive/10")}
      aria-label={t.jump(said.length > 0 ? said.join(", ") : t.jumpEmpty)}
      onClick={() => {
        const card = target.current;
        card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        card?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      }}
    >
      {failed > 0 && (
        <>
          <AlertIcon className="size-3.5" />
          {failed}
        </>
      )}
      <PaperclipIcon className="size-3.5" />
      {uploading !== null ? percent(uploading) : attached > 0 && attached}
      {moving !== null && (
        <>
          <TransferIcon className="size-3.5" />
          {percent(moving)}
        </>
      )}
      <ChevronDownIcon className="size-3.5" />
    </Button>
  );
}
