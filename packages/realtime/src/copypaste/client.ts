"use client";

import {
  checkConnectionWhenShown,
  type CheckedSocket,
  reconnectDelay,
  type ConnectTransport,
  type JoinStatus,
  LiveSyncLimitError,
  type PresenceState,
  type RealtimeTransport,
  type TransportChannel,
  type TransportConnection,
} from "@copypaste/client/realtime";
import {
  applyPresenceDiff,
  type ClientFrame,
  CLOSE_CODES,
  HEARTBEAT_MS,
  liveSyncLimitOf,
  parseFrame,
  ServerFrame,
} from "@copypaste/protocol/wire";

/** How long a track waits for the server's reply before it counts as refused. */
export const TRACK_TIMEOUT_MS = 10_000;

/** Closes that end every channel for good; any other close reconnects. */
const FOR_GOOD: readonly number[] = Object.values(CLOSE_CODES);

type Channel = {
  topic: string;
  presenceKey: string | null;
  /** Set by `join`: the channel is joined again after each reconnect. */
  onStatus: ((status: JoinStatus) => void) | null;
  /** The status last reported; null while the first join is in flight. */
  status: JoinStatus | null;
  /** Ended by the server: never joined again on this connection. */
  over: boolean;
  broadcasts: Map<string, ((payload: unknown) => unknown)[]>;
  presence: ((state: PresenceState) => unknown)[];
  /** The presence the server last sent whole, with each diff since applied. */
  presenceState: PresenceState;
};

/** Where CopyPaste's realtime server is: its websocket origin, e.g. wss://realtime.example.com. */
export type CopypasteTransportSettings = { url: string };

/** CopyPaste's realtime server (`apps/realtime-node`), at the settings' URL, over a WebSocket. */
export const copypasteRealtimeClient: RealtimeTransport<CopypasteTransportSettings> = {
  // Nothing to load: the browser's own WebSocket.
  preload() {},
  configure({ url }): ConnectTransport {
    return (token) => connectWs(url, token);
  },
};

async function connectWs(url: string, token: () => Promise<string>): Promise<TransportConnection> {
  const channels = new Map<string, Channel>();
  const tracks = new Map<number, (ok: boolean) => void>();
  let socket: WebSocket | null = null;
  /** Closed by us, or by the server for good: never connected again. */
  let finished = false;
  /** What every channel ended with, once the server ended the connection for good; else null. */
  let endedWith: JoinStatus | null = null;
  let reconnects = 0;
  /** Asked to connect while the socket was closing: its close reconnects at once. */
  let reconnectWhenClosed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let nextRef = 0;
  /** The token the current socket's server got; null until it gets one. */
  let sentToken: string | null = null;
  let pendingHeartbeatRef: number | null = null;

  /**
   * Sends on `on` only while it is open, so a continuation that outlived its socket sends nothing:
   * a socket is replaced only once its close is heard. Whether it was sent.
   */
  const sendOn = (on: WebSocket, message: ClientFrame) => {
    if (on.readyState !== WebSocket.OPEN) return false;
    on.send(JSON.stringify(message));
    return true;
  };
  const send = (message: ClientFrame) => socket !== null && sendOn(socket, message);

  /** Hands `on`'s server the token, unless it already has it; throws when there is none. */
  const sendToken = async (on: WebSocket) => {
    const current = await token();
    if (current === sentToken) return;
    if (sendOn(on, { type: "auth", token: current })) sentToken = current;
  };

  const sendJoin = (channel: Channel) => {
    if (channel.onStatus === null || channel.over) return;
    send({
      type: "join",
      topic: channel.topic,
      ...(channel.presenceKey === null ? {} : { presenceKey: channel.presenceKey }),
    });
  };

  /** Reports `status` once per change: a join refused or cut short ends too. */
  const report = (channel: Channel, status: JoinStatus) => {
    if (channel.onStatus === null || channel.status === status) return;
    channel.status = status;
    channel.onStatus(status);
  };

  /**
   * Sends a heartbeat, then asks for the token and hands the server a new one (`sendToken`); or,
   * while the last heartbeat still has no reply, closes the socket to reconnect. Never rejects: a
   * token that can't be had now is asked for again at the next heartbeat.
   */
  const sendHeartbeat = async () => {
    const on = socket;
    if (on === null) return;
    // One still without a reply means the connection is gone: drop it, and reconnect.
    if (pendingHeartbeatRef !== null) {
      on.close();
      return;
    }
    pendingHeartbeatRef = ++nextRef;
    sendOn(on, { type: "heartbeat", ref: pendingHeartbeatRef });
    // The server closes the connection only once the token it holds expires.
    await sendToken(on).catch(() => {});
  };

  const onMessage = (message: ServerFrame) => {
    switch (message.type) {
      case "joined":
      case "ended": {
        const channel = channels.get(message.topic);
        if (!channel) return;
        if (message.type === "ended") channel.over = true;
        report(channel, message.type);
        return;
      }
      case "tracked":
        tracks.get(message.ref)?.(message.ok);
        return;
      case "broadcast":
        for (const hear of channels.get(message.topic)?.broadcasts.get(message.event) ?? []) {
          void hear(message.payload);
        }
        return;
      case "presence":
      case "presence-diff": {
        const channel = channels.get(message.topic);
        if (!channel) return;
        channel.presenceState =
          message.type === "presence"
            ? message.state
            : applyPresenceDiff(channel.presenceState, message);
        for (const hear of channel.presence) void hear(channel.presenceState);
        return;
      }
      case "heartbeat":
        if (message.ref === pendingHeartbeatRef) pendingHeartbeatRef = null;
        return;
    }
  };

  const onClose = (code: number) => {
    clearInterval(heartbeatTimer);
    socket = null;
    sentToken = null;
    pendingHeartbeatRef = null;
    // Each answer removes its own track.
    for (const answer of tracks.values()) answer(false);
    const endsWith = liveSyncLimitOf(code) ?? "ended";
    for (const channel of channels.values()) report(channel, endsWith);
    if (FOR_GOOD.includes(code)) {
      finished = true;
      endedWith = endsWith;
    }
    if (finished) return;
    const delay = reconnectWhenClosed ? 0 : reconnectDelay(reconnects);
    reconnectWhenClosed = false;
    reconnects += 1;
    // A failed open closes its socket, which schedules the next try.
    reconnectTimer = setTimeout(() => void open().catch(() => {}), delay);
  };

  /** Opens the socket and hands the server the token: only then may channels be joined. */
  const open = () =>
    new Promise<void>((resolve, reject) => {
      const opened = new WebSocket(url);
      socket = opened;
      opened.onmessage = (event) => {
        // A binary frame reads as no message.
        const message = parseFrame(ServerFrame, String(event.data));
        if (message) onMessage(message);
      };
      // Always the held socket's: one is replaced only once its close is heard.
      opened.onclose = (event) => {
        const limit = liveSyncLimitOf(event.code);
        reject(limit ? new LiveSyncLimitError(limit) : new Error("Realtime connection closed"));
        onClose(event.code);
      };
      opened.onopen = () => {
        sendToken(opened)
          .then(() => {
            // Closed meanwhile: its close already rejected, and scheduled what comes next.
            if (socket !== opened) return;
            reconnects = 0;
            heartbeatTimer = setInterval(() => void sendHeartbeat(), HEARTBEAT_MS);
            for (const channel of channels.values()) sendJoin(channel);
            resolve();
          })
          .catch((error: unknown) => {
            reject(error instanceof Error ? error : new Error(String(error)));
            opened.close();
          });
      };
    });

  const checked: CheckedSocket = {
    isConnected: () => socket?.readyState === WebSocket.OPEN,
    connect: () => {
      if (finished) return;
      // A woken tab's socket can be closed with its close event still to come, and only that
      // event says whether the server ended the connection for good.
      if (socket !== null) {
        if (socket.readyState >= WebSocket.CLOSING) reconnectWhenClosed = true;
        return;
      }
      clearTimeout(reconnectTimer);
      void open().catch(() => {});
    },
    sendHeartbeat,
    get pendingHeartbeatRef() {
      return pendingHeartbeatRef;
    },
  };

  try {
    await open();
  } catch (error) {
    // No one holds a connection that never opened, so no one could close it: it never retries.
    finished = true;
    clearTimeout(reconnectTimer);
    throw error;
  }
  const stopChecking = checkConnectionWhenShown(checked);

  return {
    channel(topic, options) {
      const channel: Channel = {
        topic,
        presenceKey: options?.presenceKey ?? null,
        onStatus: null,
        status: null,
        over: false,
        broadcasts: new Map(),
        presence: [],
        presenceState: {},
      };
      channels.set(topic, channel);
      return asTransportChannel(channel);
    },
    close() {
      finished = true;
      stopChecking();
      clearTimeout(reconnectTimer);
      for (const channel of channels.values()) send({ type: "leave", topic: channel.topic });
      channels.clear();
      socket?.close(1000);
    },
  };

  function asTransportChannel(channel: Channel): TransportChannel {
    return {
      onBroadcast(event, hear) {
        const heard = channel.broadcasts.get(event) ?? [];
        channel.broadcasts.set(event, [...heard, hear]);
      },
      onPresenceSync(hear) {
        channel.presence.push(hear);
      },
      join(onStatus) {
        channel.onStatus = onStatus;
        // Ended for good before this join: no reconnect would ever send it.
        if (endedWith !== null) report(channel, endedWith);
        else sendJoin(channel);
      },
      track(payload) {
        if (channel.status !== "joined") return Promise.resolve(false);
        const ref = ++nextRef;
        return new Promise<boolean>((resolve) => {
          const timeout = setTimeout(() => answer(false), TRACK_TIMEOUT_MS);
          const answer = (ok: boolean) => {
            clearTimeout(timeout);
            tracks.delete(ref);
            resolve(ok);
          };
          tracks.set(ref, answer);
          send({ type: "track", topic: channel.topic, ref, payload });
        });
      },
      send(event, payload) {
        if (channel.status === "joined")
          send({ type: "broadcast", topic: channel.topic, event, payload });
      },
    };
  }
}
