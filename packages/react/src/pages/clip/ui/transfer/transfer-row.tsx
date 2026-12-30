"use client";

import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { DownloadIcon } from "@lynstack/gom-react/icons/download";
import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { XIcon } from "@lynstack/gom-react/icons/x";
import type { ReactNode } from "react";
import { RECOVER_MS, type TransferEnd, type TransferState } from "#/shared/direct-transfer";
import { formatSize, useLocale, useMessages, type Messages } from "#/shared/i18n";
import { fileKind } from "#/shared/lib";
import { Button } from "#/shared/ui";
import type { TransferAction, TransferEntry } from "../../model/transfer/tab-transfers";
import { FileTile } from "../files/file-tile";

type Words = Messages["clip"]["transfer"];

/** The ends after which the sender's person may send the same file to the same device again. */
const RETRIES: readonly TransferEnd[] = ["lost", "peerLeft", "failed"];

/** Why a transfer ended (`state`), as its row says it at this end (`role`). */
function endedLine(
  t: Words,
  role: TransferEntry["role"],
  state: Extract<TransferState, { phase: "ended" }>,
  peer: string,
) {
  const sending = role === "sending";
  const lines: Record<TransferEnd, string> = {
    declined: sending ? t.declined(peer) : t.canceled,
    unsupported: sending ? t.unsupported(peer) : t.unsupportedTitle,
    canceled: state.byPeer ? (sending ? t.canceledThere(peer) : t.canceledBySender) : t.canceled,
    lost: sending ? t.lost(peer) : t.lostHere,
    peerLeft: sending ? t.lost(peer) : t.lostHere,
    failed: sending ? t.failed : t.failedHere,
    mismatch: t.mismatch,
    noRoute: t.noRoute,
  };
  return lines[state.reason];
}

/**
 * What the row's line under the file's name says while it isn't moving bytes, nor ended: only a
 * sender's waits as a row, a receiver's invite being a prompt (`promptOf`).
 */
function waitingLine(t: Words, entry: TransferEntry, peer: string) {
  return entry.state.phase === "waiting" ? t.inviting(peer) : t.comparing(peer);
}

/** The mark on a transfer's tile once it ended; while it goes, its direction's. */
const BADGE_ICONS: Partial<Record<"going" | "done" | "ended", ReactNode>> = {
  done: <CheckIcon />,
  ended: <XIcon />,
};

/**
 * One transfer among the clip's files: the file, who it goes to or comes from, how far it is
 * (moving, held, reconnecting), and how it ended; cancel while it goes, hide once it ended, and
 * send again where a sender may.
 */
export function TransferRow({
  entry,
  peer,
  onAct,
}: {
  entry: TransferEntry;
  /** The other device's name. */
  peer: string;
  onAct: (action: TransferAction) => void;
}) {
  const t = useMessages().clip.transfer;
  const { locale } = useLocale();
  const { state, file } = entry;
  const size = (bytes: number) => formatSize(bytes, locale);
  // How it ended is read to a screen reader by the card over the page (`TransferCard`).
  const ended = state.phase === "ended" ? endedLine(t, entry.role, state, peer) : "";
  const tone = state.phase === "done" ? "done" : state.phase === "ended" ? "ended" : "going";

  return (
    <li className="flex items-start gap-3 py-2 text-sm">
      <FileTile
        file={fileKind(file.name, file.type)}
        badge={{
          tone,
          icon:
            BADGE_ICONS[tone] ?? (entry.role === "sending" ? <TransferIcon /> : <DownloadIcon />),
        }}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{file.name}</p>
        <RowDetail t={t} entry={entry} state={state} peer={peer} ended={ended} size={size} />
      </div>
      <RowActions t={t} entry={entry} onAct={onAct} />
    </li>
  );
}

function RowDetail({
  t,
  entry,
  state,
  peer,
  ended,
  size,
}: {
  t: Words;
  entry: TransferEntry;
  state: TransferState;
  peer: string;
  ended: string;
  size: (bytes: number) => string;
}) {
  if (state.phase === "done") {
    const line =
      entry.role === "sending" ? t.sent(peer, size(state.total)) : t.saved(size(state.total));
    return <p className="text-xs text-success-foreground">{line}</p>;
  }
  if (state.phase === "ended") return <p className="text-xs text-destructive">{ended}</p>;
  if (state.phase !== "moving") {
    return <p className="truncate text-xs text-muted-foreground">{waitingLine(t, entry, peer)}</p>;
  }
  const percent = state.total > 0 ? Math.round((state.bytes / state.total) * 100) : 0;
  const going = entry.role === "sending" ? t.sending(peer) : t.receiving(peer);
  const status = state.reconnecting ? t.reconnecting : state.held ? t.held(peer) : going;
  const seconds = RECOVER_MS / 1000;
  const detail = state.reconnecting
    ? t.reconnectingDetail(seconds)
    : state.held
      ? t.heldDetail(peer, seconds)
      : `${size(state.bytes)} / ${size(state.total)}`;
  return (
    <>
      <p className="truncate text-xs text-muted-foreground">{status}</p>
      <div
        role="progressbar"
        aria-label={going}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-border"
      >
        <div
          className={`h-full transition-[width] ${state.held || state.reconnecting ? "bg-muted-foreground" : "bg-primary"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground tabular-nums">{detail}</p>
    </>
  );
}

function RowActions({
  t,
  entry,
  onAct,
}: {
  t: Words;
  entry: TransferEntry;
  onAct: (action: TransferAction) => void;
}) {
  const { state } = entry;
  const finished = state.phase === "done" || state.phase === "ended";
  const retries =
    entry.role === "sending" && state.phase === "ended" && RETRIES.includes(state.reason);
  return (
    <div className="flex shrink-0 items-center gap-1">
      {retries && (
        <Button variant="secondary" size="xs" onClick={() => onAct({ do: "retry" })}>
          {t.retry}
        </Button>
      )}
      <Button
        variant="ghost"
        size="xs"
        onClick={() => onAct({ do: finished ? "dismiss" : "cancel" })}
      >
        {finished ? t.hide : t.cancel}
      </Button>
    </div>
  );
}
