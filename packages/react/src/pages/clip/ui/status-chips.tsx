"use client";

import { useMessages } from "#/shared/i18n";
import type { NotLiveStatus } from "#/shared/realtime";
import {
  AlertIcon,
  Badge,
  badgeVariants,
  Button,
  FlameIcon,
  LockIcon,
  Popover,
  useAnnouncement,
} from "#/shared/ui";
import { LIVE_SYNC_RETRY_AFTER_MS, useHeldFor, useLiveSyncWords } from "./live-sync-status";

/**
 * The badges beside the clip's name: encrypted, burn after read, deleted from the server once
 * burned, and why live sync isn't running. Live sync the person can try again shows in the
 * warning's color, a badge that opens its hint and Try again, and from `sm` Try again beside it
 * too once down for `LIVE_SYNC_RETRY_AFTER_MS`: all in the name's line, so nothing below it
 * moves. Down by the server's setup, it is muted, its hint beside it. Live sync going down is read
 * to screen readers (`useAnnouncement`).
 *
 * `compact`, in a phone's row of chips: each badge a chip's height, live sync's in short words
 * that truncate; encrypted and burn after read left out (`ClipNameMarks` shows them by the name);
 * every hint, and Try again, only in its badge's panel, so the row never wraps.
 */
export function StatusChips({
  encrypted,
  burnOn,
  burned,
  liveSync,
  onRetryLiveSync,
  compact = false,
}: {
  encrypted: boolean;
  burnOn: boolean;
  burned: boolean;
  /** Why live sync isn't running, if it should be. */
  liveSync: NotLiveStatus | null;
  /** Joins live sync again at once. */
  onRetryLiveSync: () => void;
  compact?: boolean;
}) {
  const m = useMessages();
  const t = m.clip.status;
  const liveSyncWords = useLiveSyncWords();
  const liveSyncSaid = liveSync && liveSyncWords[liveSync];
  useAnnouncement(liveSyncSaid ? `${liveSyncSaid.label}. ${liveSyncSaid.hint}` : "");
  const offersRetry = useHeldFor(!!liveSyncSaid?.actionable, LIVE_SYNC_RETRY_AFTER_MS);
  const size = compact ? "chip" : "default";
  return (
    <>
      {encrypted && !compact && (
        <Badge variant="outline">
          <LockIcon />
          {t.encrypted}
        </Badge>
      )}
      {burnOn && !compact && (
        <Badge variant="outline">
          <FlameIcon />
          {t.burnAfterRead}
        </Badge>
      )}
      {burned && (
        <Badge variant="destructive" size={size}>
          {t.deletedFromServer}
        </Badge>
      )}
      {liveSyncSaid &&
        (liveSyncSaid.actionable || compact ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Popover
              label={liveSyncSaid.label}
              trigger={
                <>
                  <AlertIcon />
                  <span className="truncate">
                    {compact ? liveSyncSaid.short : liveSyncSaid.label}
                  </span>
                </>
              }
              triggerClassName={badgeVariants({
                variant: liveSyncSaid.actionable ? "warning" : "muted",
                size,
                asButton: true,
                className: "max-w-full",
              })}
              className="w-72"
            >
              <div className="flex flex-col items-start gap-2 p-1.5">
                <p>{liveSyncSaid.hint}</p>
                {liveSyncSaid.actionable && (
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
        ) : (
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <Badge variant="muted">
              <AlertIcon />
              {liveSyncSaid.label}
            </Badge>
            <span className="text-xs text-muted-foreground">{liveSyncSaid.hint}</span>
          </span>
        ))}
    </>
  );
}
