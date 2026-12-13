"use client";

import {
  LiveSyncSetupError,
  preconnectOrigin,
  realtimeDriverOf,
} from "@copypaste/client/live-sync-settings";
import { grantRunsLow, type JoinStatus } from "@copypaste/client/realtime";
import { DIRECT_EVENTS, parseDirectSignal, type DirectSignal } from "@copypaste/protocol/api";
import type { LiveSyncLimit } from "@copypaste/protocol/wire";
import {
  PEER_EVENTS,
  SERVER_EVENTS,
  type ClipMessage,
  type DeviceKey,
  type RealtimeGrant,
} from "#/shared/api";
import { clientConfig } from "#/shared/config";
import { sendingCap } from "#/shared/lib";
import { generateDeviceKey } from "./device-key";
import { isPastDeviceLimit } from "./device-limit";
import { createDeviceTracker, DEVICE_EVENTS, type ChannelDevice } from "./device-tracker";
import { hear } from "./hear";
import type { PresenceInfo } from "./presence";
import { connectHostRealtime, preloadRealtimeClient } from "./realtime-clients";

/**
 * Connection state, for the live-sync indicator. "live" only once this device is among the
 * devices allowed to sync and hears the events channel too; "full": too many devices are, so this
 * one left; "offline": either channel dropped or never joined; a `LiveSyncLimit`: the realtime
 * server ended the connection, or refused it, at that limit of its own; "unavailable": the server
 * has no live sync, so joining is never tried again. `connectClipChannel` reports each but
 * "unavailable", which its caller sets when the connect is refused for that reason, or at once
 * for a host that runs without live sync (`hostRunsLiveSync`).
 */
export type ChannelStatus =
  "connecting" | "live" | "full" | "offline" | LiveSyncLimit | "unavailable";
/** The statuses in which the channel delivers changes, or soon may. */
const MAY_DELIVER = ["connecting", "live"] as const satisfies readonly ChannelStatus[];
/** A status in which the channel can't deliver changes, so the page must catch up itself. */
export type NotLiveStatus = Exclude<ChannelStatus, (typeof MAY_DELIVER)[number]>;

/** The status a channel's join leaves once it ended as `status` says. */
export const statusOfEnd = (status: Exclude<JoinStatus, "joined">): "offline" | LiveSyncLimit =>
  status === "ended" ? "offline" : status;

export function isNotLive(status: ChannelStatus): status is NotLiveStatus {
  return !MAY_DELIVER.some((delivering) => delivering === status);
}

/** A joined (or joining) clip channel; `close` also disconnects the socket. */
export type ClipChannel = {
  /** The clip whose channels these are, as the grant joined with names it (null: a free name). */
  forClip: RealtimeGrant["forClip"];
  /**
   * Whether the grant named the clip's notice channel alone (`topic: null`): a device proving
   * none of an encrypted clip's key, which joins again once it may sync.
   */
  noticesAlone: boolean;
  /**
   * Returns false, without sending, until this device is let in: the channel joined and its
   * presence listed within `maxDevices`, again after every rejoin.
   */
  send: (message: ClipMessage) => boolean;
  /**
   * Sends a direct transfer's signal as `send` sends a message, `MAX_DIRECT_SIGNALS_PER_SECOND`
   * at most; false when it didn't go.
   */
  sendDirect: (signal: DirectSignal) => boolean;
  /** Called on each keystroke, so the other devices show this one as typing. */
  noteTyping: () => void;
  /** Fetches a grant with an owner badge, e.g. after this device created the clip. */
  ensureOwnerBadge: () => Promise<void>;
  close: () => void;
};

/**
 * The clip's events channel alone, as a grant naming no channel of the clip's gives it: a device
 * proving no key of an encrypted clip hears the clip change, end or get a new key, never its
 * devices, and sends nothing. "live" once it hears them; `statusOfEnd`'s while it doesn't.
 */
async function listenToEvents(
  connect: Awaited<ReturnType<typeof connectHostRealtime>>,
  first: RealtimeGrant,
  requestGrant: () => Promise<RealtimeGrant>,
  options: Pick<
    Parameters<typeof connectClipChannel>[0],
    "onMessage" | "onEventsJoined" | "onStatus"
  >,
): Promise<ClipChannel> {
  let grant = first;
  let ended = false;
  const connection = await connect(async () => {
    if (grantRunsLow(grant)) grant = await requestGrant();
    return grant.token;
  });
  const events = connection.channel(grant.eventsTopic);
  hear(events, SERVER_EVENTS, options.onMessage);
  options.onStatus("connecting");
  events.join((status: JoinStatus) => {
    if (ended) return;
    if (status !== "joined") return options.onStatus(statusOfEnd(status));
    options.onEventsJoined();
    options.onStatus("live");
  });
  return {
    forClip: first.forClip,
    noticesAlone: true,
    send: () => false,
    sendDirect: () => false,
    noteTyping: () => {},
    ensureOwnerBadge: async () => {},
    close() {
      ended = true;
      connection.close();
    },
  };
}

/**
 * Caps the direct transfers' signals this device sends: a transfer sends a few, but one
 * restarting ICE again and again must not send past what a realtime server takes of one
 * connection (`FRAME_BUDGET`), which would close it.
 */
export const MAX_DIRECT_SIGNALS_PER_SECOND = 10;

/** After the server refuses this device's presence, publish it again this much later. */
export const TRACK_RETRY_MS = 2_000;

export { TOKEN_REFRESH_MARGIN_SECONDS } from "@copypaste/client/realtime";

/**
 * Whether the host runs live sync, as its settings say: false only for one that says it runs
 * without (`NO_LIVE_SYNC`), where a page shows so at once and joins nothing. A setting that is
 * wrong counts as on: it fails where the channel connects, and is reported there.
 */
export function hostRunsLiveSync(): boolean {
  try {
    return realtimeDriverOf(clientConfig()) !== null;
  } catch {
    return true;
  }
}

/**
 * Starts downloading the transport the host installs for its realtime server early, e.g. while
 * the clip itself loads, resolving once it has, at once for a host that runs without live sync;
 * never rejects.
 */
export async function preloadRealtime(): Promise<void> {
  try {
    const driver = realtimeDriverOf(clientConfig());
    if (driver) await preloadRealtimeClient(driver);
  } catch {
    // A driver name with no transport fails where the channel connects, and is reported there.
  }
}

/**
 * The origin the live sync's websocket goes to (`preconnectOrigin`), for a page to start its
 * handshake early; null when the host runs without live sync, names no realtime server's URL, or
 * names one `preconnectOrigin` refuses. A host that names one but sets up the rest wrong is
 * preconnected all the same.
 */
export function realtimeToPreconnect(): string | null {
  try {
    return preconnectOrigin(clientConfig());
  } catch (err) {
    // A setup that is wrong fails where the channel connects, and is reported there.
    if (err instanceof LiveSyncSetupError) return null;
    throw err;
  }
}

/**
 * Joins the clip's channel and its events channel under a token from `grant`, publishes this
 * device's presence, and leaves as "full" once the presence lists it past `maxDevices`
 * (`isPastDeviceLimit`); sends nothing until it is let in. A grant naming no channel of the
 * clip's (`topic` null) only listens to the events channel (`listenToEvents`): `onDevices` is
 * then never called, and nothing is sent.
 *
 * Rejects as `connectHostRealtime` does (a host without live sync, settings missing, no transport
 * installed for them), or if the first `grant` fails.
 */
export async function connectClipChannel(options: {
  /** Asks the API for a grant; the creator's device gets a badge naming `deviceKey`. */
  grant: (deviceKey: DeviceKey) => Promise<RealtimeGrant>;
  presenceKey: string;
  /** This device's name, shown to the others. */
  device: string;
  /** The devices that may sync live; the newest past it leaves, with status "full". */
  maxDevices: number;
  /** Each message the other devices send on the clip's channel, or the server on its events one. */
  onMessage: (message: ClipMessage) => void;
  /** The events channel joined, again too: what the server announced before it went unheard. */
  onEventsJoined: () => void;
  /** Each direct transfer's signal the other devices send on the clip's channel. */
  onDirect: (signal: DirectSignal) => void;
  onDevices: (devices: ChannelDevice[]) => void;
  onStatus: (status: ChannelStatus) => void;
}): Promise<ClipChannel> {
  const connect = await connectHostRealtime();

  const deviceKey = await generateDeviceKey();
  const requestGrant = () => options.grant(deviceKey.publicKey);
  const first = await requestGrant();
  const { topic } = first;
  if (topic === null) return listenToEvents(connect, first, requestGrant, options);
  let grant = first;
  // `channel` is used only once joined, which is after it is created below.
  let joined = false;
  /** Whether this device is within the device limit at the latest presence sync. */
  let admitted = false;
  /** After close or "full", the channel's own status changes no longer matter. */
  let ended = false;
  /** Whether the events channel is joined: only then can this device hear every save. */
  let eventsJoined = false;
  /** Whether "live" was reported since the channels last joined. */
  let shownLive = false;
  /** Reports "live" once this device is let in on the clip's channel and hears the events one. */
  const showLiveOnceJoined = () => {
    if (!admitted || !eventsJoined || shownLive) return;
    shownLive = true;
    options.onStatus("live");
  };
  const self: PresenceInfo = {
    joinedAt: first.issuedAt,
    device: options.device,
    deviceKey: deviceKey.publicKey,
    ownerBadge: first.ownerBadge,
  };
  /** Publishes this device's presence, again after a refusal: until it's listed, it can't join. */
  const track = () => {
    if (!joined) return;
    devices.setTracked(false);
    void channel.track(self).then((tracked) => {
      devices.setTracked(tracked);
      if (!tracked) setTimeout(track, TRACK_RETRY_MS);
    });
  };
  const broadcast = (event: string, payload: Record<string, unknown>) => {
    // Unjoined, a transport may send it some other way: realtime-js, one HTTP request a message.
    if (joined) channel.send(event, payload);
    return joined;
  };
  const devices = createDeviceTracker({
    topic,
    selfKey: options.presenceKey,
    privateKey: deviceKey.privateKey,
    hasOwnerBadge: () => grant.ownerBadge !== null,
    send: broadcast,
    onDevices: (list) => {
      const past = isPastDeviceLimit(list, options.presenceKey, options.maxDevices);
      if (past === null) return; // undecided until its own presence is listed
      if (past) return leaveAsFull();
      if (!admitted) {
        admitted = true;
        showLiveOnceJoined();
      }
      options.onDevices(list);
    },
  });
  devices.setServerKey(first.ownerKey);

  /** Takes a new grant; a changed owner badge is published at once. */
  const adoptGrant = (next: RealtimeGrant) => {
    grant = next;
    devices.setServerKey(next.ownerKey);
    if (next.ownerBadge?.sig === self.ownerBadge?.sig) return;
    self.ownerBadge = next.ownerBadge;
    track();
  };

  // Asked for on connect and on every heartbeat; only fetch a new token when this one runs low.
  const connection = await connect(async () => {
    if (grantRunsLow(grant)) {
      adoptGrant(await requestGrant());
    }
    return grant.token;
  });

  const channel = connection.channel(topic, { presenceKey: options.presenceKey });

  // Only the server sends on the events channel: what devices could forge is heard nowhere else.
  const events = connection.channel(grant.eventsTopic);
  hear(channel, PEER_EVENTS, options.onMessage);
  hear(events, SERVER_EVENTS, options.onMessage);
  for (const event of DEVICE_EVENTS) {
    channel.onBroadcast(event, (payload) => devices.receive(event, payload));
  }
  for (const event of DIRECT_EVENTS) {
    channel.onBroadcast(event, (payload) => {
      const signal = parseDirectSignal(event, payload);
      if (signal) options.onDirect(signal);
    });
  }
  const mayDirect = sendingCap(MAX_DIRECT_SIGNALS_PER_SECOND, Date.now);
  // Returns the check, so a test can await the sync it started.
  channel.onPresenceSync((state) => devices.sync(state));

  function close() {
    ended = true;
    joined = false;
    devices.dispose();
    connection.close();
  }

  function leaveAsFull() {
    close();
    options.onStatus("full");
  }

  options.onStatus("connecting");
  events.join((status: JoinStatus) => {
    if (ended) return;
    eventsJoined = status === "joined";
    if (status === "joined") {
      options.onEventsJoined();
      showLiveOnceJoined();
      return;
    }
    shownLive = false;
    // Saves go unheard while it is down: the channels join again, and catch up.
    options.onStatus(statusOfEnd(status));
  });
  channel.join((status: JoinStatus) => {
    if (ended) return;
    joined = status === "joined";
    admitted = false;
    shownLive = false;
    if (status === "joined") {
      track(); // "live" once the presence that lists it shows it within the limit
      return;
    }
    // Devices listed before a disconnect may have left.
    devices.clear();
    options.onDevices([]);
    options.onStatus(statusOfEnd(status));
  });

  return {
    forClip: first.forClip,
    noticesAlone: false,
    // Clip messages wait until this device is let in, so one past the limit never sends text.
    send: (message) => admitted && broadcast(message.event, message.payload),
    sendDirect: (signal) => admitted && mayDirect() && broadcast(signal.event, signal.payload),
    noteTyping: () => devices.noteTyping(),
    async ensureOwnerBadge() {
      if (!ended && !grant.ownerBadge) adoptGrant(await requestGrant());
    },
    close,
  };
}
