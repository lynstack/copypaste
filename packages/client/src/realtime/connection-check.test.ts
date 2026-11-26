// @vitest-environment jsdom
import { doc } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkConnectionWhenShown, SHOWN_CHECK_MS } from "./connection-check.ts";

/** A Realtime client whose heartbeats are answered only when the test says so. */
function fakeSocket({ connected = true } = {}) {
  let ref = 0;
  const socket = {
    connected,
    pendingHeartbeatRef: null as string | null,
    heartbeats: 0,
    connects: 0,
    isConnected: () => socket.connected,
    connect: () => void socket.connects++,
    sendHeartbeat: async () => {
      socket.heartbeats++;
      socket.pendingHeartbeatRef = String(++ref);
    },
    answer: () => void (socket.pendingHeartbeatRef = null),
  };
  return socket;
}

let visibility: DocumentVisibilityState = "visible";
const show = (event = "visibilitychange") => {
  visibility = "visible";
  (event === "pageshow" ? window : document).dispatchEvent(new Event(event));
};

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});

describe("checkConnectionWhenShown", () => {
  it("sends a heartbeat when the tab is shown again, and nothing more once it's answered", () => {
    const socket = fakeSocket();
    const stop = checkConnectionWhenShown(socket);
    show();
    expect(socket.heartbeats).toBe(1);
    socket.answer();
    vi.advanceTimersByTime(SHOWN_CHECK_MS);
    expect(socket.heartbeats).toBe(1);
    stop();
  });

  it("sends another while the first goes unanswered, which makes Realtime reconnect", () => {
    const socket = fakeSocket();
    const stop = checkConnectionWhenShown(socket);
    show();
    vi.advanceTimersByTime(SHOWN_CHECK_MS - 1);
    expect(socket.heartbeats).toBe(1);
    vi.advanceTimersByTime(1);
    expect(socket.heartbeats).toBe(2);
    stop();
  });

  it("waits on a heartbeat already unanswered rather than sending one at once", () => {
    const socket = fakeSocket();
    void socket.sendHeartbeat();
    const stop = checkConnectionWhenShown(socket);
    show("resume");
    expect(socket.heartbeats).toBe(1);
    vi.advanceTimersByTime(SHOWN_CHECK_MS);
    expect(socket.heartbeats).toBe(2);
    stop();
  });

  it("connects at once when the connection is down, as after the back-forward cache", () => {
    const socket = fakeSocket({ connected: false });
    const stop = checkConnectionWhenShown(socket);
    show("pageshow");
    expect(socket.connects).toBe(1);
    expect(socket.heartbeats).toBe(0);
    stop();
  });

  it("checks once for the events that come together, and not while hidden", () => {
    const socket = fakeSocket();
    const stop = checkConnectionWhenShown(socket);
    show();
    show("pageshow");
    expect(socket.heartbeats).toBe(1);
    socket.answer();
    vi.advanceTimersByTime(SHOWN_CHECK_MS);

    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(socket.heartbeats).toBe(1);
    stop();
  });

  it("stops listening once stopped", () => {
    const socket = fakeSocket();
    checkConnectionWhenShown(socket)();
    show();
    expect(socket.heartbeats).toBe(0);
  });
});

describe("checkConnectionWhenShown outside a page", () => {
  it("checks nothing, and stops without failing", () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("window", undefined);
    const socket = fakeSocket({ connected: false });
    const stop = checkConnectionWhenShown(socket);
    vi.advanceTimersByTime(SHOWN_CHECK_MS);
    stop();
    expect({ heartbeats: socket.heartbeats, connects: socket.connects }).toEqual({
      heartbeats: 0,
      connects: 0,
    });
  });
});

describe("the live sync doc", () => {
  it("states how long a shown tab's heartbeat may go unanswered", () => {
    expect(doc("docs/architecture/live-sync.md")).toContain(`within ${SHOWN_CHECK_MS / 1000} s`);
  });
});
