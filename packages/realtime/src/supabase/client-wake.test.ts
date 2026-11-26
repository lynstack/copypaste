// @vitest-environment jsdom
import {
  type JoinStatus,
  longestReconnectWait,
  type TransportConnection,
} from "@copypaste/client/realtime";
import { defined } from "@copypaste/vitest-config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseRealtimeClient } from "./client.ts";

// Real realtime-js and the patched @supabase/phoenix on a fake socket: what a socket replaced in
// a woken or restored tab does depends on when its close event comes, which a mock can't show.

/** A browser WebSocket whose events the test delivers, each when it chooses. */
class FakeSocket {
  static made: FakeSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = FakeSocket.CONNECTING;
  bufferedAmount = 0;
  binaryType = "arraybuffer";
  onopen: ((event: object) => void) | null = null;
  onclose: ((event: object) => void) | null = null;
  onerror: ((event: object) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  /** The events this socket sent, as [joinRef, ref, topic, event]. */
  sent: unknown[][] = [];
  /** Off: the server stopped answering, as on a connection that died silently. */
  answersHeartbeats = true;

  constructor() {
    FakeSocket.made.push(this);
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.({});
  }

  send(data: unknown) {
    if (typeof data !== "string") return;
    const [joinRef, ref, topic, event] = JSON.parse(data) as unknown[];
    this.sent.push([joinRef, ref, topic, event]);
    if (event === "phx_join" || (event === "heartbeat" && this.answersHeartbeats)) {
      const reply = [joinRef, ref, topic, "phx_reply", { status: "ok", response: {} }];
      this.onmessage?.({ data: JSON.stringify(reply) });
    }
  }

  /** Like a browser's: closing until the close event comes, as its own task (`deliverClose`). */
  close() {
    if (this.readyState < FakeSocket.CLOSING) this.readyState = FakeSocket.CLOSING;
  }

  /** Closed by the browser while the tab is frozen: the close event waits for the resume. */
  dropWhileFrozen() {
    this.readyState = FakeSocket.CLOSED;
  }

  deliverClose() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code: 1006, reason: "", wasClean: false });
  }

  joined(topic: string) {
    return this.sent.filter(([, , to, event]) => to === topic && event === "phx_join").length;
  }
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  // As a browser fires it: phoenix listens on the window.
  document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
}

function connect() {
  return supabaseRealtimeClient.configure({
    url: "https://example.supabase.co",
    publishableKey: "a",
  })(async () => "token");
}

/** Lets realtime-js finish what it does after a promise (auth, the join after it). */
const settle = () => vi.advanceTimersByTimeAsync(0);

let connection: TransportConnection | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.made = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  setVisibility("visible");
});
/** phoenix's teardown checks a closing socket at 150, 300, 450 and 600 ms, then gives up. */
const TEARDOWN_GIVES_UP_MS = 150 + 300 + 450 + 600;

/** realtime-js's default `heartbeatIntervalMs`, which the transport keeps. */
const HEARTBEAT_MS = 25_000;

// A client whose socket is left closing still answers pageshow on the window: each test's
// client lets go of its sockets, so the next test's events reach only its own.
afterEach(async () => {
  connection?.close();
  connection = null;
  for (const socket of FakeSocket.made) socket.deliverClose();
  await vi.advanceTimersByTimeAsync(TEARDOWN_GIVES_UP_MS);
  const made = FakeSocket.made.length;
  window.dispatchEvent(new Event("pageshow"));
  await vi.advanceTimersByTimeAsync(2 * HEARTBEAT_MS + longestReconnectWait(0));
  expect(FakeSocket.made).toHaveLength(made);
});

describe("supabaseRealtimeClient, when a socket is replaced before its close arrives", () => {
  it("joins its channels again when the socket reconnects before the old one's close arrives", async () => {
    connection = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-abc").join((status) => statuses.push(status));
    await settle();
    const asleep = defined(FakeSocket.made[0]);
    asleep.open();
    await settle();
    expect(asleep.joined("realtime:clip-abc")).toBe(1);
    expect(statuses).toEqual(["joined"]);

    // Edge's sleeping tabs close the socket of a frozen tab; its close event waits for the resume,
    // and runs after the visibilitychange that shows the tab again.
    setVisibility("hidden");
    asleep.dropWhileFrozen();
    setVisibility("visible");
    asleep.deliverClose();
    await settle();
    const woken = defined(FakeSocket.made[1]);
    woken.open();
    await settle();

    expect(woken.joined("realtime:clip-abc")).toBe(1);
    expect(statuses).toEqual(["joined", "ended", "joined"]);
  });

  it("reports no failed join when a socket that never opened is replaced on show", async () => {
    connection = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-abc").join((status) => statuses.push(status));
    await settle();
    const neverOpened = defined(FakeSocket.made[0]);

    // Hidden before the first socket opened: it failed, and its close is still on its way.
    setVisibility("hidden");
    neverOpened.dropWhileFrozen();
    setVisibility("visible");
    neverOpened.deliverClose();
    await settle();
    const shown = defined(FakeSocket.made[1]);
    shown.open();
    await settle();

    expect(neverOpened.joined("realtime:clip-abc")).toBe(0);
    expect(shown.joined("realtime:clip-abc")).toBe(1);
    expect(statuses).toEqual(["joined"]);
  });

  it("keeps the new socket's close handler when the old one's close comes after a pageshow", async () => {
    connection = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-abc").join((status) => statuses.push(status));
    await settle();
    const cached = defined(FakeSocket.made[0]);
    cached.open();
    await settle();

    // Back-forward cached and restored before the old socket finished closing.
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pageshow"));
    await settle();
    const restored = defined(FakeSocket.made[1]);
    restored.open();
    await settle();
    expect(restored.joined("realtime:clip-abc")).toBe(1);
    expect(statuses).toEqual(["joined", "ended", "joined"]);

    // The old socket's late close leaves the new one alone: no failed join, no reconnect.
    cached.deliverClose();
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    expect(FakeSocket.made).toHaveLength(2);
    expect(statuses).toEqual(["joined", "ended", "joined"]);

    // The server drops the new socket: its close still reaches phoenix, which reconnects.
    restored.deliverClose();
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    defined(FakeSocket.made[2]).open();
    await settle();

    expect(FakeSocket.made).toHaveLength(3);
    expect(statuses).toEqual(["joined", "ended", "joined", "ended", "joined"]);
  });

  it("fails no join still on its way when it replaces a socket whose close it heard", async () => {
    connection = await connect();
    connection.channel("clip-abc").join(() => {});
    await settle();
    const dropped = defined(FakeSocket.made[0]);
    dropped.open();
    await settle();
    dropped.deliverClose();

    // Joined while the socket is down: the join waits for the reconnect.
    const statuses: JoinStatus[] = [];
    connection.channel("clip-events-abc").join((status) => statuses.push(status));
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    const reconnected = defined(FakeSocket.made[1]);
    reconnected.open();
    await settle();

    expect(reconnected.joined("realtime:clip-events-abc")).toBe(1);
    expect(statuses).toEqual(["joined"]);
  });

  it("opens no socket after it is closed while a heartbeat goes unanswered", async () => {
    connection = await connect();
    connection.channel("clip-abc").join(() => {});
    await settle();
    const silent = defined(FakeSocket.made[0]);
    silent.open();
    await settle();
    silent.answersHeartbeats = false;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);

    connection.close();
    connection = null;
    silent.deliverClose();
    await vi.advanceTimersByTimeAsync(2 * HEARTBEAT_MS + longestReconnectWait(0));

    expect(FakeSocket.made).toHaveLength(1);
  });
});
