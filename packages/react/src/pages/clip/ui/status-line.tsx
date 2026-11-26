"use client";

import type { RefObject } from "react";
import { textOverLimit } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { burnedFilesUntil } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { isNotLive } from "#/shared/realtime";
import { Badge, ClockIcon } from "#/shared/ui";
import { SaveIndicator } from "./controls";
import { STATUS_LINE } from "./layout";
import { Countdown } from "./panel/countdown";
import { DevicesButton } from "./panel/devices-panel";
import { ExpiryStatus } from "./panel/expiry";
import { StatusChips } from "./status-chips";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * The line under the clip's name: when the clip expires (or, once burned, until when its files
 * download; or that it isn't saved yet), its `StatusChips`, and while it can be edited, the other
 * devices and the save's state.
 */
export function StatusLine({
  handle,
  burnOn,
  holdsFiles,
  burnGraceOver,
  onBurnGraceOver,
  focusWhenGone,
}: {
  handle: ClipSessionHandle;
  /** Burn after read is on, or chosen for the clip about to be made. */
  burnOn: boolean;
  /** The clip still holds files, those past their expiry aside. */
  holdsFiles: boolean;
  /** The burned clip's files no longer download (`burnedFilesUntil` passed). */
  burnGraceOver: boolean;
  onBurnGraceOver: () => void;
  /** Where focus goes when the devices' panel leaves with it. */
  focusWhenGone: RefObject<HTMLElement | null>;
}) {
  const t = useMessages().clip.editor;
  const limits = useSiteLimits();
  const { session, view, channel } = handle;
  const { clip, burnedAt, burned, ended, readOnly } = view;
  const filesUntil = burnedAt !== null ? new Date(burnedFilesUntil(burnedAt)).toISOString() : null;
  return (
    <div className={STATUS_LINE}>
      {burned ? (
        filesUntil &&
        holdsFiles &&
        !burnGraceOver && (
          <Badge variant="muted">
            <ClockIcon />
            {t.filesDownloadableFor}
            <Countdown expiresAt={filesUntil} onExpire={onBurnGraceOver} />
          </Badge>
        )
      ) : ended ? null : clip ? (
        <ExpiryStatus expiresAt={clip.expiresAt} onExpire={() => void session.expiry.confirm()} />
      ) : (
        <span className="text-sm text-muted-foreground">{t.notSavedYet}</span>
      )}
      <StatusChips
        encrypted={!!view.key}
        burnOn={burnOn}
        stuckWrite={view.stuckWrite}
        burned={burned}
        liveSync={readOnly || !clip || !isNotLive(channel.status) ? null : channel.status}
      />
      {!readOnly && (
        <div className="ml-auto flex items-center gap-2">
          {channel.devices.length > 1 && (
            <DevicesButton
              devices={channel.devices}
              selfKey={channel.presenceKey}
              selfIsOwner={clip?.isOwner ?? false}
              focusWhenGone={focusWhenGone}
            />
          )}
          <SaveIndicator
            state={view.saveState}
            tooLarge={textOverLimit(view.text, limits) !== null}
            onRetry={() => void session.autosave.retryNow()}
          />
        </div>
      )}
    </div>
  );
}
