"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, useSiteLimits, type ClipMessage } from "#/shared/api";
import { backoffDelay, deviceName } from "#/shared/lib";
import {
  connectClipChannel,
  isNotLive,
  LiveSyncSetupError,
  type ChannelDevice,
  type ChannelStatus,
  type ClipChannel,
} from "#/shared/realtime";
import { reportClientError } from "#/shared/telemetry";
import { useOwnerBadge } from "./use-owner-badge";
import { useRecoveryWhileNotLive } from "./use-recovery-while-not-live";

/**
 * While live sync is off or full and the tab is shown, try to join again: the network may be
 * back, or a device may have left.
 */
export const REJOIN_MS = 30_000;
/** Each retry that fails again waits up to twice as long, up to this (see `backoffDelay`). */
export const REJOIN_MAX_MS = 5 * 60_000;

/** While off or full, a retry's own steps don't replace it; only its outcome does. */
function nextStatus(current: ChannelStatus, next: ChannelStatus): ChannelStatus {
  if (current === "full") return next === "live" ? next : current;
  if (current === "offline" && next === "connecting") return current;
  return next;
}

/**
 * A server without live sync, or a host that set it up wrong (`LiveSyncSetupError`), is told
 * apart from a join that may work next time: neither is tried again.
 */
const failedJoinStatus = (error: unknown): ChannelStatus =>
  error instanceof LiveSyncSetupError ||
  (error instanceof ApiError && error.code === "liveSyncUnavailable")
    ? "unavailable"
    : "offline";

/**
 * Joins the clip's live-sync channel while `enabled` and the tab knows the site's limits (how
 * many devices it lists), and lists the devices there. Failing to connect, or finding it full, is
 * not an error: the editor keeps working through the API.
 */
export function useClipChannel(options: {
  slug: string;
  /**
   * The clip as the server last told the page, null on a free name. Each clip, and each
   * burn-after-read setting of it, has channels of its own, so another one joins again, with a
   * grant for it.
   */
  serverClip: { createdAt: string; burnAfterRead: boolean } | null;
  enabled: boolean;
  /** Whether this device created the clip; once true, its presence carries an owner badge. */
  isOwner: boolean;
  onMessage: (message: ClipMessage) => void;
  /**
   * Called whenever this device may have missed changes: on every join of the channel the server
   * announces on, including rejoins, and,
   * only while live sync is off or full, each time the tab is looked at again.
   */
  onCatchUp: () => void;
}) {
  const { slug, enabled, isOwner } = options;
  const maxDevices = useSiteLimits()?.maxLiveDevices ?? null;
  const { serverClip } = options;
  const channelOf = serverClip && `${serverClip.createdAt} ${serverClip.burnAfterRead}`;
  const [status, setStatus] = useState<ChannelStatus>("connecting");
  const [devices, setDevices] = useState<ChannelDevice[]>([]);
  const [presenceKey] = useState(() => crypto.randomUUID());
  const [channel, setChannel] = useState<ClipChannel | null>(null);
  const channelRef = useRef<ClipChannel | null>(null);
  const [joinAttempt, setJoinAttempt] = useState(0);
  const rejoins = useRef(0);

  const onMessageRef = useRef(options.onMessage);
  const onCatchUpRef = useRef(options.onCatchUp);
  useEffect(() => {
    onMessageRef.current = options.onMessage;
    onCatchUpRef.current = options.onCatchUp;
  });

  useEffect(() => {
    const joins = enabled && maxDevices !== null;
    if (!joins) return;
    let canceled = false;
    let connected: ClipChannel | null = null;

    connectClipChannel({
      grant: (deviceKey) => api.realtimeGrant(slug, { presenceKey, deviceKey }),
      presenceKey,
      device: deviceName(navigator.userAgent),
      maxDevices,
      onMessage: (message) => onMessageRef.current(message),
      onEventsJoined: () => onCatchUpRef.current(),
      onDevices: setDevices,
      onStatus: (next) => {
        setStatus((current) => nextStatus(current, next));
        if (next === "live") rejoins.current = 0;
      },
    })
      .then((c) => {
        if (canceled) return c.close();
        connected = channelRef.current = c;
        setChannel(c);
      })
      .catch((error: unknown) => {
        if (canceled) return;
        // The host's to fix, so its error reporter hears it; a person sees live sync is off.
        if (error instanceof LiveSyncSetupError) reportClientError(error, "live-sync");
        setStatus((current) => nextStatus(current, failedJoinStatus(error)));
      });

    return () => {
      canceled = true;
      channelRef.current = null;
      connected?.close();
      setChannel(null);
      setDevices([]);
      setStatus((current) => nextStatus(current, "connecting"));
    };
  }, [enabled, maxDevices, slug, channelOf, presenceKey, joinAttempt]);

  // Realtime doesn't rejoin a channel the server closed, and a full channel stays full.
  const notLive = enabled && isNotLive(status) ? status : null;
  useRecoveryWhileNotLive(notLive, joinAttempt, {
    catchUp: options.onCatchUp,
    rejoin: () => {
      rejoins.current++;
      setJoinAttempt((n) => n + 1);
    },
    retryDelay: () => backoffDelay(rejoins.current, { baseMs: REJOIN_MS, maxMs: REJOIN_MAX_MS }),
  });

  useOwnerBadge(channel, isOwner);

  const send = useCallback(
    (message: ClipMessage) => channelRef.current?.send(message) ?? false,
    [],
  );

  /** Lets the other devices show this one as typing. */
  const noteTyping = useCallback(() => channelRef.current?.noteTyping(), []);

  // The channel clears the list on a disconnect; this also hides it until the next sync arrives.
  const shown = enabled && status === "live" ? devices : [];
  return {
    /** The channel's `ChannelStatus`; always "offline" while disabled. */
    status: enabled ? status : ("offline" as const),
    /** Devices on the channel, including this one; empty unless live. */
    devices: shown,
    peers: shown.length,
    /** This device's key in `devices`. */
    presenceKey,
    /** The clip whose channels this device joined (null: the free name's); undefined if none. */
    joinedFor: channel?.forClip,
    send,
    noteTyping,
  };
}
