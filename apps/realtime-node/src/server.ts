import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { clientAddress, UNKNOWN_ADDRESS } from "@copypaste/protocol/client-address";
import { sameSecret } from "@copypaste/protocol/secret";
import {
  BROADCAST_PATH,
  CLOSE_CODES,
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  DEFAULT_REALTIME_MAX_CONNECTIONS,
  HEALTH_PATH,
  type LiveSyncLimit,
  MAX_FRAME_BYTES,
  parseFrame,
  ServerBroadcast,
} from "@copypaste/protocol/wire";
import { WebSocketServer, type WebSocket } from "ws";
import { createHub, type Grant, type HubConnection } from "./hub.ts";
import { log } from "./log.ts";
import { createUsage, networkOf, type UsageLimits } from "./usage.ts";

/** How often the server pings each connection; one that missed the last ping is dropped. */
const PING_MS = 30_000;
/** How often the server logs what it holds (`realtime_stats`). */
const STATS_MS = 5 * 60_000;

/** What may wait to be sent to one connection: one that reads slower is dropped, not buffered. */
const MAX_BUFFERED_BYTES = 16 * MAX_FRAME_BYTES;

/**
 * How long a connection the server closed has to close its end before it is dropped; the hub
 * handles nothing it sends meanwhile.
 */
const CLOSE_GRACE_MS = 1000;

/**
 * The refusals at a limit one network may be told at once: each opens a connection, to close it
 * with the limit's code, so past these it is refused its upgrade (503), and learns no reason.
 */
export const TOLD_AT_ONCE = 10;

const NO_LIMITS: UsageLimits = {
  addressConnections: null,
  addressDailyBytes: null,
  dailyBytes: null,
};

/** Hears a socket's error, which would throw unheard: the socket closes itself after one. */
const ignoreError = () => {};

export type RealtimeServer = { port: number; close: () => Promise<void> };

/** The body of `req`, or null past `MAX_FRAME_BYTES`. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_FRAME_BYTES) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Starts the realtime server on `port` (0: any free one) of `host` (every address when
 * undefined): websockets at any path, speaking
 * `@copypaste/protocol`, and over HTTP `POST /broadcast` for the app's server, with
 * `serverSecret` as its Bearer token, and `GET /health`. A connection past `maxConnections` is
 * refused as it asks to upgrade (503), one past `limits` is opened and closed at once with the
 * limit's code (`LiveSyncLimit`), those open as a day runs out are closed so too, and one the
 * server closed is dropped `closeGraceMs` later unless it closed its end.
 */
export async function startRealtimeServer({
  port,
  host,
  verify,
  serverSecret,
  maxConnections = DEFAULT_REALTIME_MAX_CONNECTIONS,
  maxChannelMembers = DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  addressHeader = null,
  limits = NO_LIMITS,
  pingMs = PING_MS,
  closeGraceMs = CLOSE_GRACE_MS,
  maxBufferedBytes = MAX_BUFFERED_BYTES,
  statsMs = STATS_MS,
}: {
  port: number;
  /** The address to listen on, else every one: a test's, so no other process takes its port. */
  host?: string;
  verify: (token: string) => Promise<Grant | null>;
  serverSecret: string;
  /** The connections it holds at once, signed in or not: one more is refused. */
  maxConnections?: number;
  /** The connections one channel holds: a join past it is refused (`createHub`). */
  maxChannelMembers?: number;
  /**
   * The request header the proxy before it writes each client's address in (lower case); null, all
   * count as one address, which `limits` may then hold to nothing.
   */
  addressHeader?: string | null;
  /** What each address, and all of them together, may hold and spend. */
  limits?: UsageLimits;
  /** `CLOSE_GRACE_MS` but in tests. */
  closeGraceMs?: number;
  /** How often to ping each connection: `PING_MS` but in tests. */
  pingMs?: number;
  /** `MAX_BUFFERED_BYTES` but in tests. */
  maxBufferedBytes?: number;
  /** How often to log the hub's stats: `STATS_MS` but in tests. */
  statsMs?: number;
}): Promise<RealtimeServer> {
  const hub = createHub({ verify, maxChannelMembers });
  const usage = createUsage(limits);
  let refusedConnections = 0;
  /** The connections asked for with no address in `addressHeader`, when the host names one. */
  let unknownAddresses = 0;
  /** The connections ended or refused at each limit. */
  const stoppedAt: Record<LiveSyncLimit, number> = {
    addressFull: 0,
    addressSpent: 0,
    siteSpent: 0,
  };

  const answer = (res: ServerResponse, status: number) => {
    res.writeHead(status).end();
  };

  const onBroadcast = async (req: IncomingMessage, res: ServerResponse) => {
    const bearer = /^Bearer (.+)/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (!sameSecret(bearer, serverSecret)) return answer(res, 401);
    const body = await readBody(req);
    if (body === null) return answer(res, 413);
    const message = parseFrame(ServerBroadcast, body);
    if (message === null) return answer(res, 400);
    hub.broadcast(message.topic, message.event, message.payload);
    answer(res, 204);
  };

  const http = createServer((req, res) => {
    // Not parsed as a URL: a target such as `//` is none, and would throw.
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === HEALTH_PATH) return answer(res, 200);
    if (req.method === "POST" && path === BROADCAST_PATH) {
      onBroadcast(req, res).catch((error: unknown) => {
        log("realtime_server_error", { error });
        if (!res.headersSent) answer(res, 500);
      });
      return;
    }
    answer(res, 404);
  });

  // Upgrades are handed over here, so a failed listen rejects below rather than going to ws.
  // Pings are answered below, counted: ws's own answers would be sent on no one's account.
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_FRAME_BYTES,
    autoPong: false,
  });
  const alive = new WeakSet<WebSocket>();
  /** The connections the hub serves, each with its network. */
  const served = new Map<WebSocket, { network: string; connection: HubConnection }>();
  /** The refusals being told to each network (`TOLD_AT_ONCE`). */
  const telling = createUsage({ ...NO_LIMITS, addressConnections: TOLD_AT_ONCE });

  // ws waits 30 s for the other end's close, taking its frames meanwhile. Dropping a socket
  // that closed by then does nothing.
  const closeSocket = (socket: WebSocket, code: number) => {
    socket.close(code);
    setTimeout(() => socket.terminate(), closeGraceMs);
  };

  const refuseUpgrade = (socket: Duplex) => {
    refusedConnections += 1;
    // No one else hears this socket's errors, nor ends it: one reset as it is answered would
    // throw, and one that never closed its end would be held for good.
    socket.on("error", ignoreError);
    socket.once("finish", () => socket.destroy());
    socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
  };

  http.on("upgrade", (req, socket, head) => {
    const header = addressHeader === null ? undefined : req.headers[addressHeader];
    const address = clientAddress(header === undefined ? null : String(header));
    if (addressHeader !== null && address === UNKNOWN_ADDRESS) unknownAddresses += 1;
    const network = networkOf(address);
    const limit = usage.limitMet(network);
    const full = sockets.clients.size >= maxConnections;
    // Without the header every client is one network: `maxConnections` alone bounds the telling.
    const toldEnough = addressHeader !== null && telling.limitMet(network) !== null;
    if (full || (limit !== null && toldEnough)) return refuseUpgrade(socket);
    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (limit === null) return serve(ws, network);
      stoppedAt[limit] += 1;
      ws.on("close", telling.open(network));
      ws.on("error", ignoreError);
      closeSocket(ws, CLOSE_CODES[limit]);
    });
  });

  /** Ends the connections a day that ran out leaves nothing to: its network's, or every one. */
  const endSpent = (limit: "addressSpent" | "siteSpent", network: string) => {
    if (limit === "siteSpent") log("realtime_day_spent", {});
    const ending = [...served].filter(([, s]) => limit === "siteSpent" || s.network === network);
    stoppedAt[limit] += ending.length;
    // Every socket closed first: none is then sent that another left.
    for (const [socket] of ending) {
      served.delete(socket);
      closeSocket(socket, CLOSE_CODES[limit]);
    }
    // At once, so what they sent and the hub has yet to handle reaches no one.
    for (const [, { connection }] of ending) connection.closed();
  };

  const serve = (socket: WebSocket, network: string) => {
    alive.add(socket);
    socket.on("close", usage.open(network));
    socket.on("pong", () => alive.add(socket));
    /** Runs `send` unless too much still waits to be read, which drops the connection. */
    const write = (send: () => void) =>
      socket.bufferedAmount > maxBufferedBytes ? socket.terminate() : send();
    const connection = hub.connect({
      // ws drops what is sent once the socket closes.
      send: (frame) => write(() => socket.send(frame)),
      pong: (data) => write(() => socket.pong(data)),
      close: (code) => closeSocket(socket, code),
      spend: (bytes) => {
        const limit = usage.spend(network, bytes);
        if (limit !== null) endSpent(limit, network);
      },
    });
    served.set(socket, { network, connection });
    socket.on("message", (data, isBinary) => {
      // A binary frame is no message of the protocol, whatever it holds: the hub refuses it so.
      connection.receive(isBinary ? "" : String(data)).catch((error: unknown) => {
        log("realtime_server_error", { error });
        socket.terminate();
      });
    });
    socket.on("ping", (data) => connection.pinged(data));
    socket.on("close", () => {
      served.delete(socket);
      connection.closed();
    });
    // A frame past maxPayload, for one.
    socket.on("error", ignoreError);
  };

  // A connection dropped without a close (a phone that lost its network) leaves at the next ping.
  const pinging = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, pingMs);

  // What one instance holds, for sizing it and seeing a flood: counts only, never a topic.
  const logging = setInterval(
    () =>
      log("realtime_stats", {
        ...hub.stats(),
        refusedConnections,
        unknownAddresses,
        stoppedAt,
        spentToday: usage.spentToday(),
      }),
    statsMs,
  );

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(port, host, () => resolve());
  });

  return {
    port: (http.address() as AddressInfo).port,
    async close() {
      clearInterval(pinging);
      clearInterval(logging);
      for (const socket of sockets.clients) socket.terminate();
      await new Promise<void>((resolve) => sockets.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
