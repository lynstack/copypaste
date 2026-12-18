"use client";

import { stunServersOf } from "@copypaste/client/live-sync-settings";
import { useRef, useState } from "react";
import { useSiteLimits } from "#/shared/api";
import { clientConfig } from "#/shared/config";
import { hasPeerConnections } from "#/shared/direct-transfer";
import { useMessages, type Message } from "#/shared/i18n";
import { useWakeLock } from "./use-wake-lock";
import type { ClipSessionHandle } from "../../model/session/use-clip-session";
import type { TransferAction } from "../../model/transfer/tab-transfers";

/** Files the person chose to send directly, waiting for a device to send them to. */
export type Picking = {
  files: File[];
  /** They came from attaching, each past the site's largest attachment. */
  tooLarge: boolean;
};

/**
 * Why a file too large to attach can't be sent directly instead, where sending one isn't offered:
 * the clip burns after reading, the browser has no WebRTC, or else live sync isn't connected.
 * Null where there is no clip this device may write to, or the site runs no live sync, without
 * which no file is ever sent directly.
 */
function whyNotDirect(
  view: ClipSessionHandle["view"],
  browserCan: boolean,
  siteSyncs: boolean,
): Message | null {
  if (view.clip === null || view.readOnly || !siteSyncs) return null;
  if (view.clip.burnAfterRead) return (m) => m.clip.transfer.notDirect.burnAfterRead;
  if (!browserCan) return (m) => m.clip.transfer.notDirect.noWebRtc;
  return (m) => m.clip.transfer.notDirect.offline;
}

/**
 * Why sending a file directly isn't offered now, where the page shows it: the clip isn't saved
 * yet, this browser has no WebRTC, or else live sync isn't connected.
 */
function blockedBy(saved: boolean, browserCan: boolean): Message {
  if (!saved) return (m) => m.clip.transfer.blocked.notSaved;
  if (!browserCan) return (m) => m.clip.transfer.noWebRtc;
  return (m) => m.clip.transfer.blocked.offline;
}

/**
 * What the page shows of the tab's direct transfers, for the whole page to share: call it once.
 * Sending one is offered only on a clip live sync runs on now, where this device may write and
 * that doesn't burn after reading (whose one read a transfer would go around); the other devices
 * show on the clip's channel alone.
 */
export function useDirectTransfers(handle: ClipSessionHandle) {
  const t = useMessages().clip;
  const { session, view, channel, transfers } = handle;
  const { clip, readOnly } = view;
  const [picking, setPicking] = useState<Picking | null>(null);
  const limits = useSiteLimits();
  // The names devices had while on the clip: a transfer still names one that left.
  const names = useRef(new Map<string, string>());
  for (const d of channel.devices) names.current.set(d.key, d.device || t.devices.unknown);

  useWakeLock(transfers.entries.some((e) => e.state.phase === "moving"));
  const onClip = clip !== null && !clip.burnAfterRead && !readOnly && channel.status === "live";
  const browserCan = hasPeerConnections();
  const offered = onClip && browserCan;
  const burns = clip ? clip.burnAfterRead : view.burnForNewClip;
  const siteSyncs = channel.status !== "unavailable";
  const send = (key: string, file: File) => void session.inTab.transfers.send(key, file);
  return {
    entries: transfers.entries,
    history: transfers.history,
    /** Whether sending a file directly is offered: the files card's button, each device's row. */
    offered,
    /**
     * Whether the page offers it at all, though not now perhaps (`blocked`): on a site that runs
     * live sync, to a device that may write, on a clip that doesn't burn after reading.
     */
    shown: siteSyncs && !readOnly && !burns,
    /** Why it isn't offered now, where it is shown; null while it is offered. */
    blocked: offered ? null : blockedBy(clip !== null, browserCan),
    /** Why it isn't, where the clip would offer it but this browser can't connect directly. */
    noWebRtc: onClip && !browserCan,
    /** The site has no STUN server: two devices connect only on one network. */
    sameNetworkOnly: stunServersOf(clientConfig()).length === 0,
    nameOf: (key: string) => names.current.get(key) ?? t.devices.unknown,
    send,
    act: (id: string, action: TransferAction) => session.inTab.transfers.act(id, action),
    clearHistory: () => session.inTab.transfers.clearHistory(),
    /** The files waiting for a device to go to; null while none are (`pick`). */
    picking: offered ? picking : null,
    /** Asks which device to send `files` to. */
    pick: (files: File[], tooLarge: boolean) => setPicking({ files, tooLarge }),
    /**
     * Attaches `list` through `upload`, but each file past the site's largest, which it offers to
     * send directly where it may (`pick`); where it may not, `upload` says why it can't attach it,
     * then why it can't send it directly (`whyNotDirect`).
     */
    attach: (list: File[], upload: (files: File[], tooBigWhy: Message | null) => unknown) => {
      const max = limits?.maxFileBytes;
      const large = offered && max !== undefined ? list.filter((f) => f.size > max) : [];
      if (large.length > 0) setPicking({ files: large, tooLarge: true });
      const why = offered ? null : whyNotDirect(view, browserCan, siteSyncs);
      void upload(
        list.filter((f) => !large.includes(f)),
        why,
      );
    },
    /** Sends the files picked to the device at `key`, or none (null). */
    picked: (key: string | null) => {
      if (key && picking) for (const file of picking.files) send(key, file);
      setPicking(null);
    },
  };
}

export type DirectTransfers = ReturnType<typeof useDirectTransfers>;
