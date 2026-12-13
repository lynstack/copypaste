"use client";

import type { DirectSignal } from "@copypaste/protocol/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, useSiteLimits, type ClipMessage } from "#/shared/api";
import { backoffDelay, deviceName } from "#/shared/lib";
import {
  connectClipChannel,
  hostRunsLiveSync,
  isNotLive,
  reportFailedJoin,
  type ChannelDevice,
  type ChannelStatus,
  type ClipChannel,
} from "#/shared/realtime";
import { useOwnerBadge } from "./use-owner-badge";
import {
  REJOIN_MAX_MS,
  REJOIN_MS,
  statusWhileRecovering,
  useRecoveryWhileNotLive,
} from "./use-recovery-while-not-live";
import { type LoadedClip, useRejoinOnMove } from "./use-rejoin-on-move";

/**
 * Joins the clip's live-sync channel while `enabled` and the tab knows the site's limits (how
 * many devices it lists), and lists the devices there; on a host that runs without live sync
 * (`hostRunsLiveSync`) it joins nothing, and its status is "unavailable" from the start. Failing
 * to connect, or finding it full, is not an error: the editor keeps working through the API.
 */
export function useClipChannel(options: {
  slug: string;
  /**
   * The clip as the server last told the page, null on a free name. Each clip, each
   * burn-after-read setting of it and each of its keys (`keyId`, null while unencrypted) has
   * channels of its own, so another one joins again, with a grant for it. Its read links move them
   * too, which `channel` names (`ClipMeta.channel`; null where the page knows the clip by its
   * locked form alone): a device on channels the clip has left joins again (`useRejoinOnMove`).
   */
  serverClip: LoadedClip | null;
  /**
   * The id of the key the tab holds for the clip (null: none), whose proof the grant is asked
   * with: what an encrypted clip's channel admits depends on it, so another key joins again.
   */
  provenKeyId: string | null;
  /**
   * The version of the unencrypted clip the page shows, null while it shows none (locked, or
   * encrypted): a channel granted the clip's notices alone joins again, once for each such version,
   * as the clip's encryption was turned off since (a key taken joins again by `provenKeyId`).
   */
  plainAt: number | null;
  enabled: boolean;
  /** Whether this device created the clip; once true, its presence carries an owner badge. */
  isOwner: boolean;
  onMessage: (message: ClipMessage) => void;
  /** Each direct transfer's signal heard on the clip's channel. */
  onDirect: (signal: DirectSignal) => void;
  /**
   * Called whenever this device may have missed changes: on every join of the channel the server
   * announces on, including rejoins, and,
   * only while live sync isn't running, each time the tab is looked at again.
   */
  onCatchUp: () => void;
}) {
  const { slug, enabled, isOwner } = options;
  const maxDevices = useSiteLimits()?.maxLiveDevices ?? null;
  const { serverClip, provenKeyId } = options;
  const channelOf =
    serverClip &&
    [serverClip.createdAt, serverClip.burnAfterRead, serverClip.keyId, provenKeyId].join(" ");
  // A host that runs without live sync has nothing to join: said at once, with no request.
  const hostHasNone = !hostRunsLiveSync();
  const [joinStatus, setStatus] = useState<ChannelStatus>("connecting");
  /** When (ms) a join's outcome was last told: a day spent is the one it was told in. */
  const [statusAt, setStatusAt] = useState(0);
  const status = hostHasNone ? "unavailable" : joinStatus;
  const [devices, setDevices] = useState<ChannelDevice[]>([]);
  const [presenceKey] = useState(() => crypto.randomUUID());
  const [channel, setChannel] = useState<ClipChannel | null>(null);
  const channelRef = useRef<ClipChannel | null>(null);
  const [joinAttempt, setJoinAttempt] = useState(0);
  const rejoins = useRef(0);

  const onMessageRef = useRef(options.onMessage);
  const onDirectRef = useRef(options.onDirect);
  const onCatchUpRef = useRef(options.onCatchUp);
  useEffect(() => {
    onMessageRef.current = options.onMessage;
    onDirectRef.current = options.onDirect;
    onCatchUpRef.current = options.onCatchUp;
  });

  useEffect(() => {
    const joins = enabled && !hostHasNone && maxDevices !== null;
    if (!joins) return;
    let canceled = false;
    let connected: ClipChannel | null = null;
    // A join another replaced tells nothing: its channel is no longer the clip's as it is.
    const whileCurrent =
      <A extends unknown[]>(tell: (...args: A) => void) =>
      (...args: A) => {
        if (!canceled) tell(...args);
      };

    connectClipChannel({
      grant: (deviceKey) => api.realtimeGrant(slug, { presenceKey, deviceKey }),
      presenceKey,
      device: deviceName(navigator.userAgent),
      maxDevices,
      onMessage: whileCurrent((message) => onMessageRef.current(message)),
      onDirect: whileCurrent((signal) => onDirectRef.current(signal)),
      onEventsJoined: whileCurrent(() => onCatchUpRef.current()),
      onDevices: whileCurrent(setDevices),
      onStatus: whileCurrent((next) => {
        setStatus((current) => statusWhileRecovering(current, next));
        if (next !== "connecting") setStatusAt(Date.now());
        if (next === "live") rejoins.current = 0;
      }),
    })
      .then((c) => {
        if (canceled) return c.close();
        connected = channelRef.current = c;
        setChannel(c);
      })
      .catch((error: unknown) => {
        if (canceled) return;
        // A person sees live sync is off; what the host must fix, its error reporter hears.
        const failed = reportFailedJoin(error);
        setStatus((current) => statusWhileRecovering(current, failed));
        setStatusAt(Date.now());
      });

    return () => {
      canceled = true;
      channelRef.current = null;
      connected?.close();
      setChannel(null);
      setDevices([]);
      setStatus((current) => statusWhileRecovering(current, "connecting"));
    };
  }, [enabled, hostHasNone, maxDevices, slug, channelOf, presenceKey, joinAttempt]);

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

  // Granted its notices alone while locked out, it joins again once the clip's encryption is turned
  // off: once per unencrypted version shown, so a grant that still names the notices alone waits
  // for a load.
  const widenedAt = useRef<number | null>(null);
  const widensAt = channel?.noticesAlone === true ? options.plainAt : null;
  useEffect(() => {
    if (widensAt === null || widensAt === widenedAt.current) return;
    widenedAt.current = widensAt;
    setJoinAttempt((n) => n + 1);
  }, [widensAt]);

  useRejoinOnMove(channel?.forClip ?? null, options.serverClip, () => setJoinAttempt((n) => n + 1));

  useOwnerBadge(channel, isOwner);

  const send = useCallback(
    (message: ClipMessage) => channelRef.current?.send(message) ?? false,
    [],
  );

  const sendDirect = useCallback(
    (signal: DirectSignal) => channelRef.current?.sendDirect(signal) ?? false,
    [],
  );

  /** Lets the other devices show this one as typing. */
  const noteTyping = useCallback(() => channelRef.current?.noteTyping(), []);

  // The channel clears the list on a disconnect; this also hides it until the next sync arrives.
  const shown = enabled && status === "live" ? devices : [];
  return {
    /**
     * Whether the page would join live sync as its clip stands (`enabled`), whether or not the
     * host runs any: where it would and can't, the header says why.
     */
    joins: enabled,
    /** The channel's `ChannelStatus`; always "offline" while disabled. */
    status: enabled ? status : ("offline" as const),
    /** When (ms) the status was last told, by a join's outcome; 0 before any. */
    statusAt,
    /** Devices on the channel, including this one; empty unless live. */
    devices: shown,
    peers: shown.length,
    /** This device's key in `devices`. */
    presenceKey,
    /** The clip whose channels this device joined (null: the free name's); undefined if none. */
    joinedFor: channel?.forClip,
    /** Joins again now, as the person asked; a failure waits as long as the tries before it. */
    rejoinNow: () => setJoinAttempt((n) => n + 1),
    send,
    /** Sends a direct transfer's signal on the clip's channel; false when it didn't go. */
    sendDirect,
    noteTyping,
  };
}
