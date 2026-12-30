"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { useMessages } from "#/shared/i18n";
import type { NotLiveStatus } from "#/shared/realtime";
import { Badge, Button, Popover, statusButtonVariants, useAnnouncement } from "#/shared/ui";
import { LIVE_SYNC_RETRY_AFTER_MS, useHeldFor, useLiveSyncWords } from "./live-sync-status";

/**
 * The badges beside the clip's name: encrypted, burn after read, deleted from the server once
 * burned, and why live sync isn't running where the header says so (`inHeader`: full, offline, at
 * a limit of the server's): in the warning's color, a badge that opens its hint and, where joining
 * again can help (`rejoins`), Try again, which from `sm` is beside it too once down for
 * `LIVE_SYNC_RETRY_AFTER_MS`: all in the name's line, so nothing below it moves.
 * Down by the server's setup it shows nothing here: the text's footer says so (`CheckForChanges`),
 * as no badge can help. Live sync going down is read to screen readers.
 *
 * `compact`, in a phone's line: each badge a chip's height, in short words that truncate;
 * encrypted and burn after read left out (`ClipNameMarks` shows them by the name); the hint and
 * Try again only in the badge's panel, so the line never wraps.
 */
export function StatusChips({
  encrypted,
  burnOn,
  burned,
  liveSync,
  liveSyncAt,
  onRetryLiveSync,
  compact = false,
}: {
  encrypted: boolean;
  burnOn: boolean;
  burned: boolean;
  /** Why live sync isn't running, if it should be. */
  liveSync: NotLiveStatus | null;
  /** When (ms) that was last told. */
  liveSyncAt: number;
  /** Joins live sync again at once. */
  onRetryLiveSync: () => void;
  compact?: boolean;
}) {
  const m = useMessages();
  const t = m.clip.status;
  const liveSyncWords = useLiveSyncWords(liveSyncAt);
  const down = liveSync && liveSyncWords[liveSync];
  const liveSyncSaid = down?.inHeader ? down : null;
  useAnnouncement(liveSyncSaid ? `${liveSyncSaid.label}. ${liveSyncSaid.hint}` : "");
  const rejoins = liveSyncSaid?.rejoins ?? false;
  const offersRetry = useHeldFor(rejoins, LIVE_SYNC_RETRY_AFTER_MS);
  return (
    <>
      {encrypted && !compact && (
        <Badge variant="outline">
          <LockIcon className="size-3.5" />
          {t.encrypted}
        </Badge>
      )}
      {burnOn && !compact && (
        <Badge variant="outline">
          <FlameIcon className="size-3.5" />
          {t.burnAfterRead}
        </Badge>
      )}
      {burned && (
        <Badge variant="destructive">{compact ? t.deletedShort : t.deletedFromServer}</Badge>
      )}
      {liveSyncSaid && (
        <span className="inline-flex min-w-0 items-center gap-1">
          <Popover
            label={liveSyncSaid.label}
            trigger={
              <>
                <AlertIcon className={compact ? undefined : "size-3.5"} />
                <span className="truncate">
                  {compact ? liveSyncSaid.short : liveSyncSaid.label}
                </span>
              </>
            }
            triggerClassName={statusButtonVariants({
              variant: "warning",
              size: compact ? "md" : "xs",
              className: "max-w-full",
            })}
            className="w-72"
          >
            <div className="flex flex-col items-start gap-2 p-1.5">
              <p>{liveSyncSaid.hint}</p>
              {rejoins && (
                <Button variant="secondary" size="sm" onClick={onRetryLiveSync}>
                  {m.common.tryAgain}
                </Button>
              )}
            </div>
          </Popover>
          {/* Not on phones, where it would wrap the line: there the badge's panel offers it. */}
          {offersRetry && !compact && (
            <Button variant="ghost" size="xs" className="max-sm:hidden" onClick={onRetryLiveSync}>
              {m.common.tryAgain}
            </Button>
          )}
        </span>
      )}
    </>
  );
}
