import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { sameSecret } from "@copypaste/protocol/secret";
import {
  BROADCAST_PATH,
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  DEFAULT_REALTIME_MAX_CONNECTIONS,
  HEALTH_PATH,
  MAX_FRAME_BYTES,
  parseFrame,
  ServerBroadcast,
} from "@copypaste/protocol/wire";
import { WebSocketServer, type WebSocket } from "ws";
import { createHub, type Grant } from "./hub.ts";
import { log } from "./log.ts";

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
 * refused as it asks to upgrade (503), and one the server closed is dropped `closeGraceMs` later
 * unless it closed its end.
 */
export async function startRealtimeServer({
  port,
  host,
  verify,
  serverSecret,
  maxConnections = DEFAULT_REALTIME_MAX_CONNECTIONS,
  maxChannelMembers = DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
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
  let refusedConnections = 0;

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
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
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
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  http.on("upgrade", (req, socket, head) => {
    if (sockets.clients.size >= maxConnections) {
      refusedConnections += 1;
      // No one else hears this socket's errors, nor ends it: one reset as it is answered would
      // throw, and one that never closed its end would be held for good.
      socket.on("error", () => {});
      socket.once("finish", () => socket.destroy());
      socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws, req));
  });
  const alive = new WeakSet<WebSocket>();

  sockets.on("connection", (socket) => {
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    // ws waits 30 s for the other end's close, taking its frames meanwhile. Dropping a socket
    // that closed by then does nothing.
    const close = (code: number) => {
      socket.close(code);
      setTimeout(() => socket.terminate(), closeGraceMs);
    };
    const connection = hub.connect({
      // ws drops what is sent once the socket closes.
      send: (frame) => {
        if (socket.bufferedAmount > maxBufferedBytes) return socket.terminate();
        socket.send(frame);
      },
      close,
    });
    socket.on("message", (data, isBinary) => {
      // A binary frame is no message of the protocol, whatever it holds: the hub refuses it so.
      connection.receive(isBinary ? "" : String(data)).catch((error: unknown) => {
        log("realtime_server_error", { error });
        socket.terminate();
      });
    });
    socket.on("close", () => connection.closed());
    // ws closes the socket itself after an error (a frame past maxPayload); unheard, it throws.
    socket.on("error", () => {});
  });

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
    () => log("realtime_stats", { ...hub.stats(), refusedConnections }),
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
