"use client";

import { useSiteLimits } from "#/shared/api";
import { useMessages } from "#/shared/i18n";
import type { NotLiveStatus } from "#/shared/realtime";
import { AlertIcon, Badge, FlameIcon, LockIcon } from "#/shared/ui";
import type { TabWrite } from "../model/session/tab-write";

/**
 * The status line's badges and notes beside the expiry: encrypted, burn after read, the kind of a
 * change stuck on its way to the server, deleted from the server once burned, and why live sync
 * isn't running. Stuck changes and live sync speak through live regions.
 */
export function StatusChips({
  encrypted,
  burnOn,
  stuckWrite,
  burned,
  liveSync,
}: {
  encrypted: boolean;
  burnOn: boolean;
  /** The kind of the tab's oldest change that can't reach the server yet; null when none. */
  stuckWrite: TabWrite["kind"] | null;
  burned: boolean;
  /** Why live sync isn't running, if it should be. */
  liveSync: NotLiveStatus | null;
}) {
  const t = useMessages().clip.status;
  // Live sync is full only on a channel joined under the site's known limits.
  const maxDevices = useSiteLimits()?.maxLiveDevices;
  const fullHint = maxDevices === undefined ? t.liveSyncOffHint : t.liveSyncFullHint(maxDevices);
  const liveSyncWords: Record<NotLiveStatus, { label: string; hint: string }> = {
    full: { label: t.liveSyncFull, hint: fullHint },
    offline: { label: t.liveSyncOff, hint: t.liveSyncOffHint },
    unavailable: { label: t.liveSyncOff, hint: t.liveSyncUnavailableHint },
  };
  return (
    <>
      {encrypted && (
        <Badge>
          <LockIcon />
          {t.encrypted}
        </Badge>
      )}
      {burnOn && (
        <Badge>
          <FlameIcon />
          {t.burnAfterRead}
        </Badge>
      )}
      {/* Always rendered, so screen readers hear when a change is stuck. */}
      <span role="status" className="contents">
        {stuckWrite && (
          <span className="text-xs text-muted-foreground">{t.retrying[stuckWrite]}</span>
        )}
      </span>
      {burned && <Badge variant="destructive">{t.deletedFromServer}</Badge>}
      {/* Always rendered, so screen readers hear when live sync stops or fills up. */}
      <span role="status" className="contents">
        {liveSync && (
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <Badge variant="muted">
              <AlertIcon />
              {liveSyncWords[liveSync].label}
            </Badge>
            <span className="text-xs text-muted-foreground">{liveSyncWords[liveSync].hint}</span>
          </span>
        )}
      </span>
    </>
  );
}
