import type { ClipMessage, ClipPayload } from "#/shared/api";
import type { ChannelDevice } from "#/shared/realtime";
import type * as SharedRealtime from "#/shared/realtime";
import { world, type Member } from "./fake-world";

/** The free name's channel, where the server announces a create. */
export const FREE_CHANNEL = "free";

/**
 * Like the server's topics: each clip under the name, burning or not, has its own channel, apart
 * from the name's.
 */
export const channelOf = (clip: ClipPayload | null) =>
  clip ? `clip:${clip.createdAt}:${clip.burnAfterRead}` : FREE_CHANNEL;

/** What the grant says the channels joined are for, as the server answers it. */
const forClipOf = (clip: ClipPayload | null) =>
  clip && { createdAt: clip.createdAt, burnAfterRead: clip.burnAfterRead };

const membersOn = (channel: string) => [...world.members].filter((m) => m.channel === channel);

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
 * What the server announces on a channel, by default the current clip's: every member there
 * gets it, the sender too.
 */
export function serverAnnounce(message: ClipMessage, channel = channelOf(world.clip)) {
  world.announced.push(message);
  if (world.announcementsLost) return;
  for (const m of membersOn(channel)) setTimeout(() => m.onMessage(message), 0);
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

/** The clip's Realtime channel, backed by `world`. */
export function fakeRealtime(actual: typeof SharedRealtime): typeof SharedRealtime {
  peerEvents = actual.PEER_EVENTS;
  return {
    ...actual,
    preloadRealtime: async () => {},
    connectClipChannel: async (options: {
      presenceKey: string;
      onMessage: (m: ClipMessage) => void;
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
      if (world.channelFull) {
        // Like the real channel: connecting, then full once presence shows it past the limit.
        options.onStatus("connecting");
        await world.fullGate;
        options.onStatus("full");
        return {
          forClip: forClipOf(world.clip),
          send: () => false,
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
        send: (message) => {
          world.sent.push(message);
          // Like Realtime: what a device sends reaches the others only where they listen for it.
          if (!actual.PEER_EVENTS.includes(message.event)) return true;
          for (const m of membersOn(self.channel)) {
            if (m !== self) setTimeout(() => m.onMessage(message), 0);
          }
          return true;
        },
        noteTyping: () => {
          self.typing = true;
          syncPresence();
        },
        ensureOwnerBadge: async () => {
          world.badgeRequests++;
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
