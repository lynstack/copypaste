import { mayReceive, maySend, type TokenTopics } from "@copypaste/protocol/claims";
import {
  AUTH_WAIT_MS,
  ClientFrame,
  CLOSE_CODES,
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  MAX_PRESENCE_BYTES,
  parseFrame,
  type PresenceDiff,
  type PresenceState,
  type ServerFrame,
} from "@copypaste/protocol/wire";
import { createFrameBudget } from "./frame-budget.ts";

/**
 * What a hub holds at one moment (`stats`), for its log, and what it refused since it started:
 * the connections it closed for sending past `FRAME_BUDGET` (`closedOverBudget`), and the joins
 * it refused on a channel already full (`refusedJoins`).
 */
export type HubStats = {
  connections: number;
  channels: number;
  largestChannel: number;
  closedOverBudget: number;
  refusedJoins: number;
};

/** What a verified token grants: the channels it admits, until `expiresAt` (Unix seconds). */
export type Grant = { topics: TokenTopics; expiresAt: number };

/**
 * One browser's connection, as the hub reaches it: `send` takes a `ServerFrame` encoded as
 * JSON, encoded once for every member a message fans out to. `spend` is told the bytes sent on
 * its account (`costOf`), to this connection or to others, and may be told after it closed; it
 * may end any connection at once, this one too (`HubConnection.closed`). `pong` answers a
 * websocket ping with its data.
 */
export type Peer = {
  send: (frame: string) => void;
  pong: (data: Buffer) => void;
  close: (code: number) => void;
  spend: (bytes: number) => void;
};

/** About what the network adds to a frame: the websocket's, TLS's, TCP's and IP's headers. */
export const FRAME_OVERHEAD_BYTES = 100;

/** What sending `frame` once takes of the server's bandwidth, in bytes. */
export const costOf = (frame: string | Buffer): number =>
  Buffer.byteLength(frame) + FRAME_OVERHEAD_BYTES;

/**
 * A connection the hub serves: each frame it receives, each websocket ping, taken from the same
 * budget and answered on its account, and its end, after which nothing it sent is handled.
 */
export type HubConnection = {
  receive: (frame: string) => Promise<void>;
  pinged: (data: Buffer) => void;
  closed: () => void;
};

type Connection = {
  peer: Peer;
  grant: Grant | null;
  /** The channels this connection joined, and its presence on each. */
  joined: Map<string, Member>;
  expiry: ReturnType<typeof setTimeout> | undefined;
  /** False once closed, by either end: frames still queued are dropped. */
  open: boolean;
};

type Member = {
  connection: Connection;
  /** The channel's members, this one among them. */
  members: Set<Member>;
  presenceKey: string | null;
  /** Whether its token lets it hear the channel's presence, not just its broadcasts. */
  hearsPresence: boolean;
  /**
   * Its presence key and the payload it tracked last, with its `presence_ref`, and when among
   * the hub's tracks (`order`); null until then.
   */
  presence: { key: string; meta: Record<string, unknown>; order: number } | null;
};

/**
 * The channels of one realtime server, in memory: who joined each, their presence, and the
 * messages between them. Admits a connection only on the channels its token names, and to hear
 * their presence only where it may, as the policies on `realtime.messages` do (`mayReceive`,
 * `maySend`).
 */
export function createHub({
  verify,
  maxChannelMembers = DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  newRef = () => crypto.randomUUID(),
}: {
  /** The grant a token carries; null when it is invalid or expired. */
  verify: (token: string) => Promise<Grant | null>;
  /**
   * The connections one channel holds: a join past it is refused (`ended`), so no message fans
   * out, and no presence state grows, past it.
   */
  maxChannelMembers?: number;
  /** A new `presence_ref`, each time a connection tracks. */
  newRef?: () => string;
}) {
  const channels = new Map<string, Set<Member>>();
  /** The connections not yet closed, signed in or not. */
  const open = new Set<Connection>();
  let tracks = 0;
  let closedOverBudget = 0;
  let refusedJoins = 0;

  /** Sends `message` to `connection`, on its own account. */
  const sendTo = (connection: Connection, message: ServerFrame) => {
    const frame = JSON.stringify(message);
    connection.peer.send(frame);
    connection.peer.spend(costOf(frame));
  };

  /**
   * Sends `message` to each of `members`, encoded once for all of them, on the
   * account of `from`, the connection that caused it: one device can't spend the day of those it
   * writes to. Null: the app's server did, so each member is sent it on its own account.
   */
  const fanOut = (members: Iterable<Member>, message: ServerFrame, from: Connection | null) => {
    const frame = JSON.stringify(message);
    let sent = 0;
    for (const { connection } of members) {
      connection.peer.send(frame);
      if (from === null) connection.peer.spend(costOf(frame));
      else sent += costOf(frame);
    }
    if (sent > 0) from?.peer.spend(sent);
  };

  /**
   * The presence of `members`, each key's payloads oldest tracked first: the order its diffs
   * leave a state in (`applyPresenceDiff` adds each join last), which readers take the last of.
   */
  const presenceState = (members: Set<Member>): PresenceState => {
    const state: PresenceState = {};
    const tracked = [...members].flatMap(({ presence }) => (presence ? [presence] : []));
    for (const { key, meta } of tracked.sort((a, b) => a.order - b.order)) {
      (state[key] ??= []).push(meta);
    }
    return state;
  };

  /**
   * Tells each of `members` who may hear presence what `from` changed in `topic`'s presence: never
   * the whole state again.
   */
  const syncPresence = (
    from: Connection,
    topic: string,
    members: Set<Member>,
    diff: PresenceDiff,
  ) =>
    fanOut(
      [...members].filter((m) => m.hearsPresence),
      { type: "presence-diff", topic, ...diff },
      from,
    );

  /** `presence` as a diff's side: its payload under its key; none when it never tracked. */
  const entry = (presence: Member["presence"]): PresenceState =>
    presence === null ? {} : { [presence.key]: [presence.meta] };

  /** Removes `connection` from `topic`; `ended` tells it so, as the server ends it. */
  const leave = (connection: Connection, topic: string, ended: boolean) => {
    const member = connection.joined.get(topic);
    if (!member) return;
    connection.joined.delete(topic);
    member.members.delete(member);
    if (member.members.size === 0) channels.delete(topic);
    if (ended) sendTo(connection, { type: "ended", topic });
    if (member.presence !== null) {
      syncPresence(connection, topic, member.members, {
        joins: {},
        leaves: entry(member.presence),
      });
    }
  };

  const leaveAll = (connection: Connection) => {
    connection.open = false;
    for (const topic of [...connection.joined.keys()]) leave(connection, topic, false);
    clearTimeout(connection.expiry);
  };

  const refuse = (connection: Connection, code: number) => {
    leaveAll(connection);
    connection.peer.close(code);
  };

  const authorize = async (connection: Connection, token: string) => {
    const grant = await verify(token);
    if (!connection.open) return;
    if (grant === null) return refuse(connection, CLOSE_CODES.tokenRefused);
    connection.grant = grant;
    // A new token may name other channels: those it no longer admits end, and on the others it
    // hears presence as it now may.
    for (const [topic, member] of [...connection.joined]) {
      if (!mayReceive(grant.topics, topic, "broadcast")) leave(connection, topic, true);
      else member.hearsPresence = mayReceive(grant.topics, topic, "presence");
    }
    clearTimeout(connection.expiry);
    connection.expiry = setTimeout(
      () => refuse(connection, CLOSE_CODES.tokenRefused),
      Math.max(0, grant.expiresAt * 1000 - Date.now()),
    );
  };

  const join = (connection: Connection, topic: string, presenceKey: string | null) => {
    const { grant } = connection;
    if (grant === null || !mayReceive(grant.topics, topic, "broadcast")) {
      sendTo(connection, { type: "ended", topic });
      return;
    }
    const hearsPresence = mayReceive(grant.topics, topic, "presence");
    let member = connection.joined.get(topic);
    if (!member) {
      let members = channels.get(topic);
      if (members && members.size >= maxChannelMembers) {
        refusedJoins += 1;
        sendTo(connection, { type: "ended", topic });
        return;
      }
      if (!members) channels.set(topic, (members = new Set()));
      member = { connection, members, presenceKey, presence: null, hearsPresence };
      connection.joined.set(topic, member);
      members.add(member);
    }
    sendTo(connection, { type: "joined", topic });
    if (member.hearsPresence) {
      sendTo(connection, { type: "presence", topic, state: presenceState(member.members) });
    }
  };

  /** The member `connection` is on `topic` as, when it may send there. */
  const sender = (connection: Connection, topic: string): Member | null => {
    const member = connection.joined.get(topic);
    const { grant } = connection;
    return member && grant && maySend(grant.topics, topic) ? member : null;
  };

  const handle = async (connection: Connection, message: ClientFrame) => {
    switch (message.type) {
      case "auth":
        return authorize(connection, message.token);
      case "join":
        return join(connection, message.topic, message.presenceKey ?? null);
      case "leave":
        return leave(connection, message.topic, false);
      case "track": {
        const member = sender(connection, message.topic);
        const key = member?.presenceKey ?? null;
        const fits = Buffer.byteLength(JSON.stringify(message.payload)) <= MAX_PRESENCE_BYTES;
        const ok = key !== null && fits;
        sendTo(connection, { type: "tracked", ref: message.ref, ok });
        if (member === null || key === null || !fits) return;
        const left = entry(member.presence);
        const meta = { ...message.payload, presence_ref: newRef() };
        member.presence = { key, meta, order: ++tracks };
        syncPresence(connection, message.topic, member.members, {
          joins: entry(member.presence),
          leaves: left,
        });
        return;
      }
      case "broadcast": {
        const member = sender(connection, message.topic);
        if (member === null) return;
        const { topic, event, payload } = message;
        // Never back to the one that sent it.
        const others = [...member.members].filter((m) => m !== member);
        fanOut(others, { type: "broadcast", topic, event, payload }, connection);
        return;
      }
      case "heartbeat":
        sendTo(connection, { type: "heartbeat", ref: message.ref });
        return;
    }
  };

  return {
    /** Serves a new connection, closing it unless a valid token comes within `AUTH_WAIT_MS`. */
    connect(peer: Peer): HubConnection {
      const connection: Connection = {
        peer,
        grant: null,
        joined: new Map(),
        expiry: undefined,
        open: true,
      };
      open.add(connection);
      connection.expiry = setTimeout(() => {
        if (connection.grant === null) refuse(connection, CLOSE_CODES.tokenRefused);
      }, AUTH_WAIT_MS);
      const budget = createFrameBudget();
      /** Takes `bytes` received from its budget; false, closing it for good, past the budget. */
      const takes = (bytes: number) => {
        if (budget.take(bytes)) return true;
        closedOverBudget += 1;
        refuse(connection, CLOSE_CODES.rateExceeded);
        return false;
      };
      // Frames are handled one at a time, in order: a join waits for the token before it.
      let queue = Promise.resolve();
      return {
        receive(frame) {
          // Checked as the frame comes, before it queues: what a flood queues is bounded too.
          if (!connection.open) return queue;
          if (!takes(Buffer.byteLength(frame))) return queue;
          queue = queue.then(async () => {
            if (!connection.open) return;
            const message = parseFrame(ClientFrame, frame);
            if (message === null) return refuse(connection, CLOSE_CODES.badMessage);
            await handle(connection, message);
          });
          return queue;
        },
        pinged(data) {
          if (!connection.open || !takes(data.length)) return;
          peer.pong(data);
          peer.spend(costOf(data));
        },
        closed() {
          open.delete(connection);
          leaveAll(connection);
        },
      };
    },
    /** Sends `event` to every connection on `topic`, as the server: on any channel. */
    broadcast(topic: string, event: string, payload: Record<string, unknown>) {
      fanOut(channels.get(topic) ?? [], { type: "broadcast", topic, event, payload }, null);
    },
    /**
     * What the hub holds now (its open connections, the channels with a connection on them, and
     * the members of the largest of those) and what it refused since it started.
     */
    stats: (): HubStats => ({
      connections: open.size,
      channels: channels.size,
      // A reduce, not a spread: a spread of every channel would pass past the arguments' limit.
      largestChannel: [...channels.values()].reduce((most, { size }) => Math.max(most, size), 0),
      closedOverBudget,
      refusedJoins,
    }),
  };
}
