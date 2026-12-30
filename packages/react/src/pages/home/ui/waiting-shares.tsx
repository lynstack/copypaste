"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { PaperclipIcon } from "@lynstack/gom-react/icons/paperclip";
import { PlusIcon } from "@lynstack/gom-react/icons/plus";
import { ShareIcon } from "@lynstack/gom-react/icons/share";
import type { RefObject } from "react";
import { useMessages, useSay } from "#/shared/i18n";
import {
  SHARE_ERRORS,
  SHARE_MAX_BYTES,
  shareText,
  type ShareError,
  type WaitingShare,
} from "#/shared/share-target";
import { Banner, Button, cardRecipe } from "#/shared/ui";
import type { RefusedShare } from "../model/use-share-intake";

/**
 * What other apps shared that waits to be added to the new clip or discarded, a card each, and
 * why a share didn't arrive. `refused`: why the share it names couldn't be added, on its card.
 * `canAdd`: false until the site's limits are known, which adding is held to.
 */
export function WaitingShares({
  shares,
  error,
  refused,
  canAdd,
  onAdd,
  onDiscard,
  onDismissError,
  listRef,
}: {
  shares: WaitingShare[];
  error: ShareError | null;
  refused: RefusedShare | null;
  canAdd: boolean;
  onAdd: (share: WaitingShare) => void;
  onDiscard: (share: WaitingShare) => void;
  onDismissError: () => void;
  /** The list, whose buttons take focus when a neighbour goes. */
  listRef: RefObject<HTMLUListElement | null>;
}) {
  const m = useMessages();
  const t = m.home.shared;
  const say = useSay();
  const errorWords: Record<ShareError, string> = {
    [SHARE_ERRORS.failed]: t.failed,
    [SHARE_ERRORS.tooLarge]: t.tooLarge(SHARE_MAX_BYTES),
  };
  return (
    <>
      {error && (
        <Banner
          tone="danger"
          icon={<AlertIcon />}
          reads={errorWords[error]}
          appear={false}
          dismiss={{ label: m.common.dismiss, onDismiss: onDismissError }}
        >
          {errorWords[error]}
        </Banner>
      )}
      {shares.length > 0 && (
        <ul ref={listRef} aria-label={t.title} className="flex flex-col gap-3">
          {shares.map((share) => {
            const text = shareText(share);
            // Each card's buttons are named alike: what they act on tells them apart.
            const described = `share-${share.id}`;
            const why = refused?.id === share.id ? refused.words : null;
            return (
              <li
                key={share.id}
                className={cardRecipe({ padding: "sm", className: "flex flex-col gap-2" })}
              >
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="text-primary">
                    <ShareIcon />
                  </span>
                  {t.title}
                </p>
                <p
                  id={described}
                  className={
                    text
                      ? "line-clamp-2 font-mono text-sm break-words whitespace-pre-wrap"
                      : "text-sm text-muted-foreground"
                  }
                >
                  {text || t.noText}
                </p>
                {share.files.length > 0 && (
                  <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <PaperclipIcon className="size-3.5" />
                    <span id={`${described}-files`} className="truncate">
                      {t.files(share.files.length)}: {share.files.map((f) => f.name).join(", ")}
                    </span>
                  </p>
                )}
                {why && (
                  <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
                    <AlertIcon className="size-3.5" />
                    <span>{t.notAdded(say(why))}</span>
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={!canAdd}
                    aria-describedby={`${described} ${described}-files`}
                    onClick={() => onAdd(share)}
                  >
                    <PlusIcon />
                    {t.add}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-describedby={`${described} ${described}-files`}
                    onClick={() => onDiscard(share)}
                  >
                    {t.discard}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
