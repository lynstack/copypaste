"use client";

import { ClockIcon } from "@lynstack/gom-react/icons/clock";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import type { ReactNode } from "react";
import { burnedFilesUntil } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { Badge, Banner, Spinner, statusButtonVariants, useAnnouncement } from "#/shared/ui";
import { SettingPopover } from "./header-settings";
import { useLastWords } from "./last-words";
import { liveSyncDown } from "./live-sync-status";
import type { useClipPanel } from "./panel/clip-panel";
import { Countdown } from "./panel/countdown";
import { PANEL_ROW } from "./panel/panel-rows";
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
  devicesPanel,
  settingsShown = false,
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
  /** Shows the devices on the clip, in the settings' sheet. */
  onShowDevices: () => void;
  /** Where live sync's badge opens a panel of its own on the devices, as the header's does. */
  devicesPanel?: { panel: ReturnType<typeof useClipPanel>; content: ReactNode };
  /** The header's buttons show encrypted and burn after read: no badges for them here. */
  settingsShown?: boolean;
  compact?: boolean;
}) {
  const m = useMessages();
  const status = m.clip.status;
  const { view, channel } = handle;
  const { burnedAt, burned, readOnly } = view;
  const filesUntil = burnedAt !== null ? new Date(burnedFilesUntil(burnedAt)).toISOString() : null;
  // On a clip, or on the free name a new one waits on.
  const syncs = !readOnly;
  const pressed = statusButtonVariants({ variant: "success", size: compact ? "md" : "xs" });
  const devices = channel.devices.length;
  const live = (
    <>
      <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-current" />
      <span className="truncate">{compact ? status.liveShort(devices) : status.live(devices)}</span>
    </>
  );
  return (
    <div className="flex min-w-0 items-center gap-2">
      {syncs &&
        channel.status === "live" &&
        (devicesPanel ? (
          <SettingPopover
            panel={devicesPanel.panel}
            rows={[PANEL_ROW.devices]}
            label={m.clip.panel.devices}
            triggerClassName={pressed}
            trigger={live}
          >
            {devicesPanel.content}
          </SettingPopover>
        ) : (
          <button
            type="button"
            className={pressed}
            onClick={onShowDevices}
            // On a phone, in short words: named in full.
            aria-label={status.live(devices)}
          >
            {live}
          </button>
        ))}
      {syncs && channel.status === "connecting" && (
        <Badge variant="outline">
          <Spinner size="sm" />
          <span className="truncate">{status.connecting}</span>
        </Badge>
      )}
      <StatusChips
        encrypted={!settingsShown && !!view.held}
        burnOn={!settingsShown && burnOn}
        burned={burned}
        liveSync={liveSyncDown(handle)}
        liveSyncAt={channel.statusAt}
        onRetryLiveSync={channel.rejoinNow}
        compact={compact}
      />
      {burned && filesUntil && holdsFiles && !burnGraceOver && (
        <Badge variant="outline">
          <ClockIcon className="size-3.5" />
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
    { on: encrypted, label: t.encrypted, icon: <LockIcon className="size-4.5" /> },
    { on: burnOn, label: t.burnAfterRead, icon: <FlameIcon className="size-4.5" /> },
  ];
  return marks
    .filter((mark) => mark.on)
    .map((mark) => (
      <span
        key={mark.label}
        role="img"
        aria-label={mark.label}
        title={mark.label}
        className="inline-flex text-muted-foreground transition-opacity duration-150 starting:opacity-0"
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
