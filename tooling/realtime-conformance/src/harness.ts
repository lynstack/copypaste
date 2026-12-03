import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_WATCH_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  LIVE_SYNC_ROLE,
  REALTIME_TOKEN_ISSUER,
  type TokenTopics,
} from "@copypaste/protocol/claims";
import {
  REALTIME_TOKEN_TTL_SECONDS,
  type SigningKey,
  signingKeyFrom,
  signRealtimeToken,
} from "@copypaste/protocol/server";
import type { CaseClaims } from "@copypaste/protocol/topic-cases";
import { BROADCAST_PATH, type ServerFrame } from "@copypaste/protocol/wire";
import { copypasteRealtimeServer } from "@copypaste/realtime/copypaste/server";
import { SignJWT } from "jose";
import { onTestFinished } from "vitest";

/** A realtime server as the suite reaches it, running with the secrets it names. */
export type RunningServer = {
  /** Where browsers connect: its websocket origin, e.g. ws://127.0.0.1:27101. */
  wsUrl: string;
  /** Where the app's server posts its announcements and asks its health: http(s). */
  httpOrigin: string;
  /** `REALTIME_SERVER_SECRET`, as the server was started with it. */
  serverSecret: string;
  /** `REALTIME_SIGNING_KEY`: the private key whose public half the server verifies with. */
  signingKey: SigningKey;
};

/**
 * New secrets for a run: `REALTIME_SIGNING_KEY` (a P-256 JWK with a `kid`), which the suite signs
 * with and whose public half (`publicJwkOf`) the server is started on, and
 * `REALTIME_SERVER_SECRET`, 32 random characters and more, which both share.
 */
export function newServerSecrets(): { signingKey: SigningKey; serverSecret: string } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: randomUUID() };
  return { signingKey: signingKeyFrom(jwk), serverSecret: randomBytes(32).toString("base64url") };
}

/** A server the suite runs against: `start` gives it running, `close` stops what it started. */
export type RealtimeServerUnderTest = {
  name: string;
  start: () => Promise<RunningServer & { close: () => Promise<void> }>;
};

/**
 * A clip's channels of its own, so tests sharing one server never meet: `topic` and
 * `eventsTopic` as a token names them, and another clip's (`other`).
 */
export function freshClip() {
  const id = randomUUID();
  const other = randomUUID();
  return {
    topics: { topic: `clip-${id}`, eventsTopic: `clip-events-${id}`, watchTopic: null },
    other: { topic: `clip-${other}`, eventsTopic: `clip-events-${other}`, watchTopic: null },
  };
}

/**
 * A live-sync token for `topics`, signed by the app's server's own `signRealtimeToken`: for its
 * whole lifetime, or signed as long ago as leaves it `expiresInSeconds`.
 */
export async function tokenFor(
  server: RunningServer,
  topics: TokenTopics,
  expiresInSeconds = REALTIME_TOKEN_TTL_SECONDS,
): Promise<string> {
  const signedAt = Math.floor(Date.now() / 1000) - REALTIME_TOKEN_TTL_SECONDS + expiresInSeconds;
  return (await signRealtimeToken(topics, server.signingKey, signedAt)).token;
}

/**
 * A token the app's server never signs: `claims` in place of its topics' (null: none). Else
 * as `signRealtimeToken` signs one, whose claims and header it mirrors: a change there changes it.
 */
export async function tokenWithClaims(
  server: RunningServer,
  claims: CaseClaims | null,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const topics = {
    ...(claims?.topic === undefined ? {} : { [CLIP_TOPIC_CLAIM]: claims.topic }),
    ...(claims?.eventsTopic === undefined ? {} : { [CLIP_EVENTS_TOPIC_CLAIM]: claims.eventsTopic }),
    ...(claims?.watchTopic === undefined ? {} : { [CLIP_WATCH_TOPIC_CLAIM]: claims.watchTopic }),
  };
  const jwt = new SignJWT({ role: LIVE_SYNC_ROLE, ...topics })
    .setProtectedHeader({ alg: "ES256", kid: server.signingKey.jwk.kid, typ: "JWT" })
    .setIssuer(REALTIME_TOKEN_ISSUER)
    .setAudience(LIVE_SYNC_ROLE)
    .setIssuedAt(now)
    .setExpirationTime(now + REALTIME_TOKEN_TTL_SECONDS);
  const subject = claims?.topic ?? claims?.watchTopic ?? claims?.eventsTopic;
  if (subject !== undefined) jwt.setSubject(subject);
  return jwt.sign(server.signingKey.key);
}

/** How a socket ended: its close code. */
type Ended = { code: number };

/**
 * A raw connection speaking the wire protocol: every frame the server sent, in order, and a
 * wait for the next that matches, settled by the frame or the close that ends the wait.
 */
export type RawSocket = {
  /** Every message received, parsed, in order. */
  received: ServerFrame[];
  send: (message: unknown) => void;
  sendRaw: (data: string | Uint8Array<ArrayBuffer>) => void;
  /** The first message from the `from`th on that `match` takes; rejects once the socket closes. */
  next: (match: (message: ServerFrame) => boolean, from?: number) => Promise<ServerFrame>;
  /** Resolves with the close code once the socket closes. */
  ended: Promise<Ended>;
  close: () => void;
};

/** Opens a socket to `server`, closed after the test. */
export async function openSocket(server: RunningServer): Promise<RawSocket> {
  const socket = new WebSocket(server.wsUrl);
  const received: ServerFrame[] = [];
  const waiters = new Set<() => void>();
  let closed: Ended | null = null;
  const ended = new Promise<Ended>((resolve) => {
    socket.addEventListener("close", (event) => {
      closed = { code: event.code };
      resolve(closed);
      for (const wake of waiters) wake();
    });
  });
  socket.addEventListener("message", (event) => {
    received.push(JSON.parse(String(event.data)) as ServerFrame);
    for (const wake of waiters) wake();
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  onTestFinished(() => socket.close());

  const next: RawSocket["next"] = (match, from = 0) =>
    new Promise((resolve, reject) => {
      const look = () => {
        const found = received.slice(from).find(match);
        if (found) {
          waiters.delete(look);
          resolve(found);
        } else if (closed) {
          waiters.delete(look);
          reject(new Error(`The socket closed (${closed.code}) before the message came`));
        }
      };
      waiters.add(look);
      look();
    });

  return {
    received,
    send: (message) => socket.send(JSON.stringify(message)),
    sendRaw: (data) => socket.send(data),
    next,
    ended,
    close: () => socket.close(),
  };
}

let refs = 0;

/**
 * Sends a heartbeat on `socket` and waits for the reply: by then the server has handled every
 * frame `socket` sent before, as it handles a connection's frames in order.
 */
export async function heartbeatRoundTrip(socket: RawSocket): Promise<void> {
  const ref = ++refs;
  socket.send({ type: "heartbeat", ref });
  await socket.next((message) => message.type === "heartbeat" && message.ref === ref);
}

/** A socket signed in with a token for `claims`, joined to each of `topics` it is admitted to. */
export async function deviceOn(
  server: RunningServer,
  claims: TokenTopics,
  topics: string[] = [],
  presenceKey?: string,
): Promise<RawSocket> {
  const socket = await openSocket(server);
  socket.send({ type: "auth", token: await tokenFor(server, claims) });
  for (const topic of topics) {
    socket.send({ type: "join", topic, ...(presenceKey ? { presenceKey } : {}) });
    await socket.next((m) => (m.type === "joined" || m.type === "ended") && m.topic === topic);
  }
  return socket;
}

/** Announces `payload` as `event` on `topic` through the app's server's own driver. */
export const announce = (
  server: RunningServer,
  topic: string,
  event: string,
  payload: Record<string, unknown>,
) => copypasteRealtimeServer(server).broadcast(topic, event, payload);

/**
 * Posts `body` to the server's announcements with `secret`, as `copypasteRealtimeServer`'s
 * `broadcast` posts one (a change there changes it), returning the server's response: for
 * what the app's server never sends.
 */
export function postAnnouncement(
  server: RunningServer,
  body: unknown,
  secret = server.serverSecret,
) {
  return fetch(`${server.httpOrigin}${BROADCAST_PATH}`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** The event `fenceBroadcast` announces, which `broadcastsOn` leaves out. */
const FENCE_EVENT = "fence";

/** The broadcasts `socket` received on `topic`, as `[event, payload]`, but `fenceBroadcast`'s. */
export const broadcastsOn = (socket: RawSocket, topic: string) =>
  socket.received.flatMap((message) =>
    message.type === "broadcast" && message.topic === topic && message.event !== FENCE_EVENT
      ? [[message.event, message.payload] as const]
      : [],
  );

/**
 * Announces a fence broadcast on `topic` and waits until `listener` receives it: by then it has
 * received everything sent there before, as a channel's members hear in order.
 */
export async function fenceBroadcast(server: RunningServer, listener: RawSocket, topic: string) {
  const id = randomUUID();
  const from = listener.received.length;
  await announce(server, topic, FENCE_EVENT, { id });
  await listener.next(
    (m) => m.type === "broadcast" && m.event === FENCE_EVENT && m.payload.id === id,
    from,
  );
}
