import { noticeOf, type DirectSignal } from "@copypaste/protocol/api";
import type { ClipMessage, ClipPayload, ServerClipMessage } from "#/shared/api";
import type { ChannelDevice } from "#/shared/realtime";
import type * as SharedRealtime from "#/shared/realtime";
import { world, type Member } from "./fake-world";

/** The free name's channel, where the server announces a create. */
export const FREE_CHANNEL = "free";

/**
 * Like the server's topics (`clipTopics`): each clip under the name, burning or not, under each
 * key or none, and with each set of read links (`channel`, `channelMarkOf`), has its own channel,
 * apart from the name's.
 */
export const channelOf = (clip: ClipPayload | null) =>
  clip
    ? `clip:${clip.createdAt}:${clip.burnAfterRead}:${clip.keyId ?? "plain"}:${clip.channel}`
    : FREE_CHANNEL;

/**
 * Like the server's notice topic (`clipTopics`): each clip's own, burning or not, under any key,
 * which a device proving none of an encrypted clip's key hears instead of its events.
 */
export const noticeChannelOf = (clip: Pick<ClipPayload, "createdAt">) => `notice:${clip.createdAt}`;

/** What the grant says the channels joined are for, as the server answers it. */
const forClipOf = (clip: ClipPayload | null) =>
  clip && {
    createdAt: clip.createdAt,
    burnAfterRead: clip.burnAfterRead,
    keyId: clip.keyId,
    channel: clip.channel,
  };

const membersOn = (channel: string) => [...world.members].filter((m) => m.channel === channel);

/** The channels the open pages are on (`channelOf`), each once, as they joined them. */
export const channelsJoined = () => [...new Set([...world.members].map((m) => m.channel))];

/** Every member's view of who is on its channel, as Realtime's presence gives it. */
function syncPresence() {
  for (const m of world.members) {
    const devices = membersOn(m.channel).map((on) => ({
      key: on.key,
      device: "Test browser",
      joinedAt: 0,
      typing: on.typing,
      owner: false,
    }));
    m.onDevices(devices);
  }
}

/**
 * Like the server's `announce`: tells the devices on the events channel of `before`, the clip as
 * it was before the change (null: the free name's), and, of an encrypted one, its notice
 * (`noticeOf`) on its notice channel (`broadcastToClip`).
 */
export function serverAnnounce(
  message: ServerClipMessage,
  before: ClipPayload | null = world.clip,
) {
  world.announced.push(message);
  if (world.announcementsLost) return;
  const channel = channelOf(before);
  const hearing = [
    ...membersOn(channel),
    ...[...world.eventListeners].filter((l) => l.channel === channel),
  ];
  for (const m of hearing) setTimeout(() => m.onMessage(message), 0);
  if (!before?.encrypted) return;
  const notice = noticeOf(message);
  for (const l of world.eventListeners) {
    if (l.channel === noticeChannelOf(before)) setTimeout(() => l.onMessage(notice), 0);
  }
}

/** The kinds of message a device's send reaches the others with (`PEER_EVENTS`). */
let peerEvents: readonly ClipMessage["event"][] = [];

/**
 * Another device, anyone with the link, sends `message` on the clip's channel, as a tab does:
 * the others hear it only where they listen for its kind.
 */
export function sendAsDevice(message: ClipMessage) {
  world.sent.push(message);
  if (!peerEvents.includes(message.event)) return;
  for (const m of membersOn(channelOf(world.clip))) setTimeout(() => m.onMessage(message), 0);
}

/**
 * Like the real channel on a grant of the clip's notices alone: it hears the server's notices
 * (`noticeOf`) on the clip's notice channel, sends nothing, and is no device on it.
 */
function listenToEvents(
  options: {
    onMessage: (m: ClipMessage) => void;
    onStatus: (s: SharedRealtime.ChannelStatus) => void;
    onEventsJoined: () => void;
  },
  forClip: SharedRealtime.ClipChannel["forClip"],
): SharedRealtime.ClipChannel {
  const joinedFor = world.clip;
  // Granted only on an encrypted clip: its notices.
  const channel = joinedFor ? noticeChannelOf(joinedFor) : FREE_CHANNEL;
  const listener = { channel, onMessage: options.onMessage };
  world.eventListeners.add(listener);
  options.onEventsJoined();
  options.onStatus("live");
  return {
    forClip,
    noticesAlone: true,
    send: () => false,
    sendDirect: () => false,
    noteTyping: () => {},
    ensureOwnerBadge: async () => {},
    close: () => void world.eventListeners.delete(listener),
  };
}

/** The public key a fake device asks its grant with. */
const FAKE_DEVICE_KEY = { kty: "EC", crv: "P-256", x: "x", y: "y" } as const;

export function fakeRealtime(actual: typeof SharedRealtime): typeof SharedRealtime {
  peerEvents = actual.PEER_EVENTS;
  return {
    ...actual,
    preloadRealtime: async () => {},
    connectClipChannel: async (options: {
      grant: (deviceKey: typeof FAKE_DEVICE_KEY) => Promise<unknown>;
      presenceKey: string;
      onMessage: (m: ClipMessage) => void;
      onDirect: (signal: DirectSignal) => void;
      onDevices: (devices: ChannelDevice[]) => void;
      onStatus: (s: SharedRealtime.ChannelStatus) => void;
      onEventsJoined: () => void;
    }): Promise<SharedRealtime.ClipChannel> => {
      await world.joinGate;
      world.connects++;
      if (world.liveSyncUnavailable) {
        const { ApiError } = await import("#/shared/api");
        throw new ApiError(503, "refused", {
          code: "liveSyncUnavailable",
        });
      }
      if (world.liveSyncMisconfigured) {
        throw new actual.LiveSyncSetupError(
          "NEXT_PUBLIC_REALTIME_DRIVER is copypaste, which this host doesn't install (supabase)",
        );
      }
      if (world.joinFailures > 0) {
        world.joinFailures--;
        throw new Error("offline");
      }
      // Like the real channel: no join without the server's grant, which it may refuse.
      const granted = (await options.grant(FAKE_DEVICE_KEY)) as Pick<
        SharedRealtime.ClipChannel,
        "forClip"
      > & { topic: string | null };
      // Like Realtime: the network acknowledges the join on a later turn of the event loop.
      await new Promise((joined) => setTimeout(joined, 0));
      // Like the real channel: what the grant says the events are for.
      if (granted.topic === null) return listenToEvents(options, granted.forClip);
      if (world.channelFull) {
        // Like the real channel: connecting, then full once presence shows it past the limit.
        options.onStatus("connecting");
        await world.fullGate;
        options.onStatus("full");
        return {
          forClip: forClipOf(world.clip),
          noticesAlone: false,
          send: () => false,
          sendDirect: () => false,
          noteTyping: () => {},
          ensureOwnerBadge: async () => {},
          close: () => {},
        };
      }
      // Like the grant: the channels of the clip under the name as the device joins.
      const joinedFor = world.clip;
      const self: Member = {
        key: options.presenceKey,
        channel: channelOf(joinedFor),
        typing: false,
        onMessage: options.onMessage,
        onDirect: options.onDirect,
        onDevices: options.onDevices,
        onStatus: options.onStatus,
      };
      world.members.add(self);
      options.onStatus("live");
      // Like Realtime: the events channel joins beside it.
      options.onEventsJoined();
      syncPresence();
      return {
        forClip: forClipOf(joinedFor),
        noticesAlone: false,
        send: (message) => {
          world.sent.push(message);
          // Like Realtime: what a device sends reaches the others only where they listen for it.
          if (!actual.PEER_EVENTS.includes(message.event)) return true;
          for (const m of membersOn(self.channel)) {
            if (m !== self) setTimeout(() => m.onMessage(message), 0);
          }
          return true;
        },
        sendDirect: (signal) => {
          world.directSent.push(signal);
          // Like Realtime: every other device on the channel hears it.
          for (const m of membersOn(self.channel)) {
            if (m !== self) setTimeout(() => m.onDirect(signal), 0);
          }
          return true;
        },
        noteTyping: () => {
          self.typing = true;
          syncPresence();
        },
        ensureOwnerBadge: async () => {
          world.badgeRequests++;
          world.lastBadgeAt = Date.now();
          if (world.badgeFailures > 0) {
            world.badgeFailures--;
            throw new Error("offline");
          }
        },
        close: () => {
          world.members.delete(self);
          syncPresence();
        },
      };
    },
  };
}
