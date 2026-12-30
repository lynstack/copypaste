"use client";

import { ShareIcon } from "@lynstack/gom-react/icons/share";
import { XIcon } from "@lynstack/gom-react/icons/x";
import { useMessages } from "#/shared/i18n";
import { Button } from "#/shared/ui";

/**
 * The line at the top of the paste box while it holds what another app shared, put there as the
 * page opened: where it came from, and Discard, which takes all of it out.
 */
export function SharedMark({ onDiscard }: { onDiscard: () => void }) {
  const t = useMessages().home.shared;
  return (
    <div className="mb-1 flex items-center gap-2 border-b border-dashed border-border px-1.5 pt-0.5 pb-2">
      <span className="grid size-6.5 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <ShareIcon className="size-3.5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold">{t.title}</span>
        <span className="text-xs text-muted-foreground">{t.filledNote}</span>
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
        <XIcon />
        {t.discard}
      </Button>
    </div>
  );
}
