"use client";

import { burnedFilesUntil } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import {
  Badge,
  badgeVariants,
  Banner,
  ClockIcon,
  FlameIcon,
  LockIcon,
  Spinner,
  useAnnouncement,
} from "#/shared/ui";
import { useLastWords } from "./last-words";
import { liveSyncDown } from "./live-sync-status";
import { Countdown } from "./panel/countdown";
import { StatusChips } from "./status-chips";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * The clip's status: live sync joining or running (with the devices on it, which it shows), its
 * `StatusChips`, and once burned, until when its files download. Beside the clip's name, or
 * `compact` at the end of a phone's line, each a chip's height, with shorter words that truncate
 * rather than push the line past the screen.
 */
export function StatusPills({
  handle,
  burnOn,
  holdsFiles,
  burnGraceOver,
  onBurnGraceOver,
  onShowDevices,
  compact = false,
}: {
  handle: ClipSessionHandle;
  /** Burn after read is on, or chosen for the clip about to be made. */
  burnOn: boolean;
  /** The clip still holds files, those past their expiry aside. */
  holdsFiles: boolean;
  /** The burned clip's files no longer download (`burnedFilesUntil` passed). */
  burnGraceOver: boolean;
  onBurnGraceOver: () => void;
  /** Shows the devices on the clip, in the panel. */
  onShowDevices: () => void;
  compact?: boolean;
}) {
  const m = useMessages();
  const status = m.clip.status;
  const { view, channel } = handle;
  const { burnedAt, burned, readOnly } = view;
  const filesUntil = burnedAt !== null ? new Date(burnedFilesUntil(burnedAt)).toISOString() : null;
  // On a clip, or on the free name a new one waits on.
  const syncs = !readOnly;
  const size = compact ? "chip" : "default";
  const devices = channel.devices.length;
  return (
    <div className="flex min-w-0 items-center gap-2 max-lg:flex-nowrap lg:flex-wrap">
      {syncs && channel.status === "live" && (
        <button
          type="button"
          className={badgeVariants({ variant: "success", size, asButton: true })}
          onClick={onShowDevices}
          aria-label={compact ? status.live(devices) : undefined}
        >
          <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-current" />
          <span className="truncate">
            {compact ? status.liveShort(devices) : status.live(devices)}
          </span>
        </button>
      )}
      {syncs && channel.status === "connecting" && (
        <Badge variant="muted" size={size}>
          <Spinner />
          <span className="truncate">{status.connecting}</span>
        </Badge>
      )}
      <StatusChips
        encrypted={!!view.held}
        burnOn={burnOn}
        burned={burned}
        liveSync={liveSyncDown(handle)}
        liveSyncAt={channel.statusAt}
        onRetryLiveSync={channel.rejoinNow}
        compact={compact}
      />
      {burned && filesUntil && holdsFiles && !burnGraceOver && (
        <Badge variant="muted" size={size}>
          <ClockIcon />
          {compact ? m.clip.editor.filesDownloadableShort : m.clip.editor.filesDownloadableFor}
          <Countdown expiresAt={filesUntil} onExpire={onBurnGraceOver} />
        </Badge>
      )}
    </div>
  );
}

/**
 * Encrypted and burn after read as marks after the clip's name, on a phone, where its row of
 * chips has no room for their badges. Each is named for screen readers.
 */
export function ClipNameMarks({ encrypted, burnOn }: { encrypted: boolean; burnOn: boolean }) {
  const t = useMessages().clip.status;
  const marks = [
    { on: encrypted, label: t.encrypted, icon: <LockIcon /> },
    { on: burnOn, label: t.burnAfterRead, icon: <FlameIcon /> },
  ];
  return marks
    .filter((mark) => mark.on)
    .map((mark) => (
      <span
        key={mark.label}
        role="img"
        aria-label={mark.label}
        title={mark.label}
        className="inline-flex text-lg text-muted-foreground transition-opacity duration-150 starting:opacity-0"
      >
        {mark.icon}
      </span>
    ));
}

/**
 * A strip under the clip's header while a change of the tab's can't reach the server yet, by its
 * kind, read to screen readers. It slides open and closed; while closing it keeps its words.
 */
export function RetryingStrip({ handle }: { handle: ClipSessionHandle }) {
  const m = useMessages();
  const { stuckWrite } = handle.view;
  const retrying = stuckWrite ? m.clip.status.retrying[stuckWrite] : "";
  const shown = useLastWords(retrying);
  useAnnouncement(retrying);
  return (
    <Banner tone="muted" layout="strip" open={retrying !== ""} icon={<Spinner />}>
      {shown}
    </Banner>
  );
}
