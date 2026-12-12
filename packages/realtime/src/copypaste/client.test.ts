// @vitest-environment jsdom
import {
  type JoinStatus,
  LiveSyncLimitError,
  longestReconnectWait,
  RECONNECT_MAX_MS,
} from "@copypaste/client/realtime";
import {
  CLOSE_CODES,
  HEARTBEAT_MS,
  type ClientFrame,
  type ServerFrame,
} from "@copypaste/protocol/wire";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { TRACK_TIMEOUT_MS, copypasteRealtimeClient } from "./client.ts";

/** A stand-in for the browser's WebSocket: what the transport sent, and the server's side. */
class FakeSocket {
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static made: FakeSocket[] = [];
  readyState = 0;
  sent: ClientFrame[] = [];
  closedWith: number | undefined | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as ClientFrame);
  }
  close(code?: number) {
    this.closedWith = code;
    this.drop(code ?? 1005);
  }
  /** The server accepts the connection. */
  accept() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  /** The server sends `message`. */
  hear(message: ServerFrame) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /**
   * Closing or closed while the tab is frozen: its close event, `drop`, comes only after the tab
   * is shown again.
   */
  closeUnheard(readyState: typeof FakeSocket.CLOSING | typeof FakeSocket.CLOSED) {
    this.readyState = readyState;
  }
  /** The connection ends with `code`, from either end. */
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  of<T extends ClientFrame["type"]>(type: T) {
    return this.sent.filter((m): m is Extract<ClientFrame, { type: T }> => m.type === type);
  }
}

const URL = "wss://realtime.example.test";
const lastSocket = () => {
  const socket = FakeSocket.made.at(-1);
  if (!socket) throw new Error("No socket made");
  return socket;
};

/** A connection made through the transport, its first socket accepted. */
async function connect(token: () => Promise<string> = async () => "t1") {
  vi.useFakeTimers();
  FakeSocket.made = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  const connecting = copypasteRealtimeClient.configure({ url: URL })(token);
  lastSocket().accept();
  const connection = await connecting;
  // Its listeners on the document would reconnect it in a later test.
  onTestFinished(() => connection.close());
  return { connection, socket: lastSocket() };
}

/** Lets the transport's promise callbacks run. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("copypasteRealtimeClient", () => {
  it("resolves only once the token is sent, so no join goes out without it", async () => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    let release: (token: string) => void = () => {};
    const connecting = copypasteRealtimeClient.configure({ url: URL })(
      () => new Promise((r) => (release = r)),
    );
    let resolved = false;
    void connecting.then(() => (resolved = true));
    lastSocket().accept();
    await settle();
    expect(resolved).toBe(false);
    release("t1");
    const connection = await connecting;
    onTestFinished(() => connection.close());
    expect(lastSocket().url).toBe(URL);
    expect(lastSocket().sent).toEqual([{ type: "auth", token: "t1" }]);
    connection.channel("clip-a").join(() => {});
    expect(lastSocket().sent.at(-1)).toEqual({ type: "join", topic: "clip-a" });
  });

  it("rejects when the first connection closes before it opens", async () => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    const connecting = copypasteRealtimeClient.configure({ url: URL })(async () => "t1");
    lastSocket().drop(1006);
    await expect(connecting).rejects.toThrow("Realtime connection closed");
  });

  it("joins with the presence key, and reports each status the server answers", async () => {
    const { connection, socket } = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-a", { presenceKey: "k1" }).join((status) => statuses.push(status));
    expect(socket.of("join")).toEqual([{ type: "join", topic: "clip-a", presenceKey: "k1" }]);
    socket.hear({ type: "joined", topic: "clip-a" });
    socket.hear({ type: "joined", topic: "clip-a" });
    socket.hear({ type: "ended", topic: "clip-a" });
    expect(statuses).toEqual(["joined", "ended"]);
  });

  it("ends a join the server refuses, or the connection cuts short", async () => {
    const { connection, socket } = await connect();
    const refused: JoinStatus[] = [];
    const cut: JoinStatus[] = [];
    connection.channel("clip-b").join((status) => refused.push(status));
    connection.channel("clip-a").join((status) => cut.push(status));
    socket.hear({ type: "ended", topic: "clip-b" });
    expect(refused).toEqual(["ended"]);
    expect(cut).toEqual([]);
    socket.drop(1006);
    expect(cut).toEqual(["ended"]);
  });

  it("hears broadcasts and presence of its own channel only", async () => {
    const { connection, socket } = await connect();
    const heard: unknown[] = [];
    const channel = connection.channel("clip-a");
    channel.onBroadcast("update", (payload) => heard.push(["update", payload]));
    channel.onPresenceSync((state) => heard.push(["presence", state]));
    socket.hear({ type: "broadcast", topic: "clip-a", event: "update", payload: { u: 1 } });
    socket.hear({ type: "broadcast", topic: "clip-a", event: "cursor", payload: {} });
    socket.hear({ type: "broadcast", topic: "clip-b", event: "update", payload: {} });
    socket.hear({ type: "presence", topic: "clip-a", state: { k: [{ presence_ref: "r" }] } });
    expect(heard).toEqual([
      ["update", { u: 1 }],
      ["presence", { k: [{ presence_ref: "r" }] }],
    ]);
  });

  it("hears the whole presence each time, each diff applied to the state last sent whole", async () => {
    const { connection, socket } = await connect();
    const heard: unknown[] = [];
    connection.channel("clip-a").onPresenceSync((state) => heard.push(state));
    const one = { presence_ref: "r1" };
    const two = { presence_ref: "r2" };
    const oneAgain = { presence_ref: "r3" };
    socket.hear({ type: "presence", topic: "clip-a", state: { a: [one] } });
    socket.hear({ type: "presence-diff", topic: "clip-a", joins: { b: [two] }, leaves: {} });
    socket.hear({
      type: "presence-diff",
      topic: "clip-a",
      joins: { a: [oneAgain] },
      leaves: { a: [one] },
    });
    socket.hear({ type: "presence-diff", topic: "clip-b", joins: { c: [two] }, leaves: {} });
    socket.hear({ type: "presence-diff", topic: "clip-a", joins: {}, leaves: { b: [two] } });
    // Joined again (after a reconnect): the whole state starts it afresh.
    socket.hear({ type: "presence", topic: "clip-a", state: { d: [two] } });
    expect(heard).toEqual([
      { a: [one] },
      { a: [one], b: [two] },
      { a: [oneAgain], b: [two] },
      { a: [oneAgain] },
      { d: [two] },
    ]);
  });

  it("sends and tracks only once joined", async () => {
    const { connection, socket } = await connect();
    const channel = connection.channel("clip-a", { presenceKey: "k" });
    channel.join(() => {});
    channel.send("update", { u: 1 });
    expect(await channel.track({ device: "d" })).toBe(false);
    expect(socket.of("broadcast")).toEqual([]);
    expect(socket.of("track")).toEqual([]);

    socket.hear({ type: "joined", topic: "clip-a" });
    channel.send("update", { u: 1 });
    expect(socket.of("broadcast")).toEqual([
      { type: "broadcast", topic: "clip-a", event: "update", payload: { u: 1 } },
    ]);
  });

  it("answers a track as the server does, and false once it goes unanswered", async () => {
    const { connection, socket } = await connect();
    const channel = connection.channel("clip-a", { presenceKey: "k" });
    channel.join(() => {});
    socket.hear({ type: "joined", topic: "clip-a" });

    const accepted = channel.track({ device: "d" });
    const [first] = socket.of("track");
    expect(first).toMatchObject({ topic: "clip-a", payload: { device: "d" } });
    socket.hear({ type: "tracked", ref: first?.ref ?? -1, ok: true });
    expect(await accepted).toBe(true);

    const refused = channel.track({ device: "d" });
    socket.hear({ type: "tracked", ref: socket.of("track")[1]?.ref ?? -1, ok: false });
    expect(await refused).toBe(false);

    let unanswered: boolean | null = null;
    void channel.track({ device: "d" }).then((ok) => (unanswered = ok));
    await vi.advanceTimersByTimeAsync(TRACK_TIMEOUT_MS - 1);
    expect(unanswered).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(unanswered).toBe(false);
  });

  it("tells apart tracks in flight together, whatever took a ref between them", async () => {
    const { connection, socket } = await connect();
    const channel = connection.channel("clip-a", { presenceKey: "k" });
    channel.join(() => {});
    socket.hear({ type: "joined", topic: "clip-a" });
    const answers: boolean[] = [];
    void channel.track({ n: 1 }).then((ok) => answers.push(ok));
    // The heartbeat a tab shown again sends takes the next ref.
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(socket.of("heartbeat")).toHaveLength(1);
    void channel.track({ n: 2 }).then((ok) => answers.push(ok));
    const [first, second] = socket.of("track");
    socket.hear({ type: "tracked", ref: defined(first).ref, ok: true });
    socket.hear({ type: "tracked", ref: defined(second).ref, ok: false });
    await settle();
    expect(answers).toEqual([true, false]);
  });

  it("leaves no timer behind once a track is answered", async () => {
    const { connection, socket } = await connect();
    const channel = connection.channel("clip-a", { presenceKey: "k" });
    channel.join(() => {});
    socket.hear({ type: "joined", topic: "clip-a" });
    const timers = vi.getTimerCount();
    const tracked = channel.track({ device: "d" });
    socket.hear({ type: "tracked", ref: defined(socket.of("track")[0]).ref, ok: true });
    expect(await tracked).toBe(true);
    expect(vi.getTimerCount()).toBe(timers);
  });

  it("asks for the token at each heartbeat, handing the server only a new one", async () => {
    let token = "t1";
    const { socket } = await connect(async () => token);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS - 1);
    expect(socket.of("heartbeat")).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const [beat] = socket.of("heartbeat");
    expect(beat).toBeDefined();
    expect(socket.of("auth")).toEqual([{ type: "auth", token: "t1" }]);
    socket.hear({ type: "heartbeat", ref: beat?.ref ?? -1 });

    token = "t2";
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(socket.of("auth")).toEqual([
      { type: "auth", token: "t1" },
      { type: "auth", token: "t2" },
    ]);
    expect(socket.closedWith).toBeNull();
  });

  it("drops a connection whose heartbeat went unanswered, and reconnects and rejoins", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const { connection, socket } = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-a").join((status) => statuses.push(status));
    socket.hear({ type: "joined", topic: "clip-a" });

    await vi.advanceTimersByTimeAsync(2 * HEARTBEAT_MS);
    expect(socket.closedWith).toBeUndefined();
    expect(statuses).toEqual(["joined", "ended"]);

    const firstDelay = longestReconnectWait(0);
    await vi.advanceTimersByTimeAsync(firstDelay - 1);
    expect(FakeSocket.made).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const again = lastSocket();
    expect(FakeSocket.made).toHaveLength(2);
    again.accept();
    await settle();
    expect(again.sent).toEqual([
      { type: "auth", token: "t1" },
      { type: "join", topic: "clip-a" },
    ]);
    again.hear({ type: "joined", topic: "clip-a" });
    expect(statuses).toEqual(["joined", "ended", "joined"]);
  });

  it.each([
    ["the longest", 1, [2_000, 4_000, 8_000, 10_000, 10_000]],
    ["half the longest", 0, [1_000, 2_000, 4_000, 5_000, 5_000]],
  ])(
    "waits longer before each reconnect in a row, up to a cap, jittered: %s at a jitter of %d",
    async (_, jitter, delays) => {
      vi.spyOn(Math, "random").mockReturnValue(jitter);
      const { socket } = await connect();
      socket.drop(1006);
      for (const [i, delay] of delays.entries()) {
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(FakeSocket.made).toHaveLength(i + 1);
        await vi.advanceTimersByTimeAsync(1);
        expect(FakeSocket.made).toHaveLength(i + 2);
        lastSocket().drop(1006);
      }
    },
  );

  /** What a channel ends with on each close that is for good: a limit of the server's by name. */
  const ENDS: Record<keyof typeof CLOSE_CODES, JoinStatus> = {
    tokenRefused: "ended",
    badMessage: "ended",
    rateExceeded: "ended",
    addressFull: "addressFull",
    addressSpent: "addressSpent",
    siteSpent: "siteSpent",
  };
  const closes = (Object.keys(ENDS) as (keyof typeof ENDS)[]).map(
    (name) => [name, ENDS[name]] as const,
  );

  it.each(closes)(
    "ends every channel for good on a close of %s, as %s, never reconnecting",
    async (name, end) => {
      const { connection, socket } = await connect();
      const statuses: JoinStatus[] = [];
      connection.channel("clip-a").join((status) => statuses.push(status));
      socket.hear({ type: "joined", topic: "clip-a" });
      socket.drop(CLOSE_CODES[name]);
      await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
      expect(FakeSocket.made).toHaveLength(1);
      expect(statuses).toEqual(["joined", end]);
    },
  );

  it.each(closes)(
    "tells a channel joined after a close of %s that it is over: %s",
    async (name, end) => {
      const { connection, socket } = await connect();
      socket.drop(CLOSE_CODES[name]);
      const statuses: JoinStatus[] = [];
      connection.channel("clip-a").join((status) => statuses.push(status));
      expect(statuses).toEqual([end]);
    },
  );

  it("tells the limit met as it reconnects, which a drop before it didn't", async () => {
    const { connection, socket } = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-a").join((status) => statuses.push(status));
    socket.hear({ type: "joined", topic: "clip-a" });
    socket.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    lastSocket().accept();
    lastSocket().drop(CLOSE_CODES.addressFull);
    expect(statuses).toEqual(["joined", "ended", "addressFull"]);
  });

  it("rejects naming the limit the server refused the first connection at", async () => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    const connecting = copypasteRealtimeClient.configure({ url: URL })(async () => "t1");
    lastSocket().drop(CLOSE_CODES.siteSpent);
    const refused = await connecting.catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(LiveSyncLimitError);
    expect(refused).toMatchObject({
      limit: "siteSpent",
      message: "the site has used its live sync for today",
    });
  });

  it("never joins again a channel the server ended", async () => {
    const { connection, socket } = await connect();
    connection.channel("clip-a").join(() => {});
    socket.hear({ type: "ended", topic: "clip-a" });
    socket.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    lastSocket().accept();
    await settle();
    expect(lastSocket().of("join")).toEqual([]);
  });

  it("leaves every channel and closes, never reconnecting, when closed", async () => {
    const { connection, socket } = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-a").join((status) => statuses.push(status));
    connection.channel("clip-events-a").join(() => {});
    socket.hear({ type: "joined", topic: "clip-a" });
    connection.close();
    // Its own close ends no channel: the caller let go of them.
    expect(statuses).toEqual(["joined"]);
    expect(socket.of("leave")).toEqual([
      { type: "leave", topic: "clip-a" },
      { type: "leave", topic: "clip-events-a" },
    ]);
    expect(socket.closedWith).toBe(1000);
    await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("never reconnects once closed while waiting to reconnect", async () => {
    const { connection, socket } = await connect();
    socket.drop(1006);
    connection.close();
    await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("stops checking the connection when closed, removing each listener it added", async () => {
    const added = [vi.spyOn(document, "addEventListener"), vi.spyOn(window, "addEventListener")];
    const removed = [
      vi.spyOn(document, "removeEventListener"),
      vi.spyOn(window, "removeEventListener"),
    ];
    const { connection } = await connect();
    connection.close();
    expect(added.map((spy) => spy.mock.calls.length)).toEqual([2, 1]);
    expect(removed.map((spy) => spy.mock.calls)).toEqual(added.map((spy) => spy.mock.calls));
  });

  it.each([
    { case: "open", readyState: FakeSocket.OPEN, heartbeats: 1 },
    { case: "closed while the tab slept", readyState: FakeSocket.CLOSED, heartbeats: 0 },
  ])("sends $heartbeats heartbeat on a socket $case", async ({ readyState, heartbeats }) => {
    const { socket } = await connect();
    socket.readyState = readyState;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(socket.of("heartbeat")).toHaveLength(heartbeats);
  });

  it("reconnects at once when the tab is shown again after the connection dropped", async () => {
    const { socket } = await connect();
    socket.drop(1006);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.made).toHaveLength(2);
  });

  it.each([
    { case: "an Error", thrown: new Error("No grant") },
    { case: "a value that isn't an Error, as an Error", thrown: "No grant" },
  ])(
    "rejects with $case, closing its socket, when the first token can't be had",
    async ({ thrown }) => {
      vi.useFakeTimers();
      FakeSocket.made = [];
      vi.stubGlobal("WebSocket", FakeSocket);
      const connecting = copypasteRealtimeClient.configure({ url: URL })(() =>
        Promise.reject(thrown),
      );
      lastSocket().accept();
      await expect(connecting).rejects.toEqual(new Error("No grant"));
      expect(lastSocket().closedWith).toBeUndefined();
    },
  );

  it("never retries once the first token can't be had, though its close comes later", async () => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    // As a browser's: the close event comes as a task of its own, after the rejection is heard.
    vi.spyOn(FakeSocket.prototype, "close").mockImplementation(function (this: FakeSocket) {
      this.closeUnheard(FakeSocket.CLOSING);
    });
    const connecting = copypasteRealtimeClient.configure({ url: URL })(() =>
      Promise.reject(new Error("No grant")),
    );
    lastSocket().accept();
    await expect(connecting).rejects.toEqual(new Error("No grant"));
    lastSocket().drop(1005);
    await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
    expect(FakeSocket.made).toHaveLength(1);
  });

  const UNHEARD = [
    { case: "closing", readyState: FakeSocket.CLOSING },
    { case: "closed", readyState: FakeSocket.CLOSED },
  ] as const;

  it.each(UNHEARD)(
    "reconnects and rejoins at once on the late close of a socket $case while the tab slept",
    async ({ readyState }) => {
      const { connection, socket } = await connect();
      const statuses: JoinStatus[] = [];
      connection.channel("clip-a").join((status) => statuses.push(status));
      socket.hear({ type: "joined", topic: "clip-a" });
      socket.closeUnheard(readyState);
      document.dispatchEvent(new Event("visibilitychange"));
      // Only the close says whether the server ended the connection for good.
      expect(FakeSocket.made).toHaveLength(1);

      socket.drop(1006);
      await settle();
      expect(FakeSocket.made).toHaveLength(2);
      const again = lastSocket();
      again.accept();
      await settle();
      expect(again.sent).toEqual([
        { type: "auth", token: "t1" },
        { type: "join", topic: "clip-a" },
      ]);
      again.hear({ type: "joined", topic: "clip-a" });
      expect(statuses).toEqual(["joined", "ended", "joined"]);
    },
  );

  it.each(UNHEARD)(
    "never reconnects on the late close of a socket $case while the tab slept, if for good",
    async ({ readyState }) => {
      const { socket } = await connect();
      socket.closeUnheard(readyState);
      document.dispatchEvent(new Event("visibilitychange"));
      socket.drop(CLOSE_CODES.tokenRefused);
      await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
      expect(FakeSocket.made).toHaveLength(1);
    },
  );

  it("waits before trying again when a socket still connecting as the tab is shown fails", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const { socket } = await connect();
    socket.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    const connecting = lastSocket();
    document.dispatchEvent(new Event("visibilitychange"));
    connecting.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(1) - 1);
    expect(FakeSocket.made).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.made).toHaveLength(3);
  });

  it("waits again before reconnecting after a drop that followed a late close", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const { socket } = await connect();
    socket.closeUnheard(FakeSocket.CLOSED);
    document.dispatchEvent(new Event("visibilitychange"));
    socket.drop(1006);
    await settle();
    lastSocket().accept();
    await settle();
    lastSocket().drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0) - 1);
    expect(FakeSocket.made).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.made).toHaveLength(3);
  });

  it("checks a connection still up with a heartbeat when the tab is shown again", async () => {
    const { socket } = await connect();
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(socket.of("heartbeat")).toHaveLength(1);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("ignores frames it can't read and messages about channels it has none of", async () => {
    const { connection, socket } = await connect();
    const statuses: JoinStatus[] = [];
    connection.channel("clip-a").join((status) => statuses.push(status));
    connection.channel("clip-unjoined");
    socket.onmessage?.({ data: "not json" });
    socket.onmessage?.({ data: new Blob(["{}"]) });
    socket.hear({ type: "joined", topic: "clip-other" });
    socket.hear({ type: "ended", topic: "clip-unjoined" });
    socket.hear({ type: "presence", topic: "clip-other", state: {} });
    socket.hear({ type: "tracked", ref: 999, ok: true });
    expect(statuses).toEqual([]);
  });

  it("answers a track still waiting when the connection drops: false", async () => {
    const { connection, socket } = await connect();
    const channel = connection.channel("clip-a", { presenceKey: "k" });
    channel.join(() => {});
    socket.hear({ type: "joined", topic: "clip-a" });
    const tracked = channel.track({ device: "d" });
    socket.drop(1006);
    expect(await tracked).toBe(false);
  });

  it("joins again after a reconnect only the channels it was asked to join", async () => {
    const { connection, socket } = await connect();
    connection.channel("clip-a").join(() => {});
    connection.channel("clip-events-a");
    socket.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    lastSocket().accept();
    await settle();
    expect(lastSocket().of("join")).toEqual([{ type: "join", topic: "clip-a" }]);
  });

  it("counts only the answer to its own heartbeat", async () => {
    const { socket } = await connect();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    const [beat] = socket.of("heartbeat");
    socket.hear({ type: "heartbeat", ref: (beat?.ref ?? 0) + 100 });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(socket.closedWith).toBeUndefined();
  });

  it("never connects again after the server ended it for good, even when the tab is shown", async () => {
    const { socket } = await connect();
    socket.drop(CLOSE_CODES.tokenRefused);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("opens one socket when the tab is shown again mid-reconnect, and none on the timer after", async () => {
    const { socket } = await connect();
    socket.drop(1006);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.made).toHaveLength(2);
    // Still connecting: showing the tab again opens no other.
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSocket.made).toHaveLength(2);
    lastSocket().accept();
    await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
    expect(FakeSocket.made).toHaveLength(2);
  });

  it("never retries a first connection that failed, which no one could close", async () => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    const connecting = copypasteRealtimeClient.configure({ url: URL })(async () => "t1");
    lastSocket().drop(1006);
    await expect(connecting).rejects.toThrow("Realtime connection closed");
    await vi.advanceTimersByTimeAsync(10 * RECONNECT_MAX_MS);
    expect(FakeSocket.made).toHaveLength(1);
  });

  it("hands a new socket the token, whatever a token asked for on the old one did after", async () => {
    let answer: (token: string) => void = () => {};
    let held = false;
    let current = "t1";
    const token = () =>
      held ? new Promise<string>((resolve) => (answer = resolve)) : Promise.resolve(current);
    const { connection, socket } = await connect(token);
    connection.channel("clip-a").join(() => {});
    held = true;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS); // asks for the token, which waits
    socket.drop(1006);
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    const again = lastSocket();
    // The refreshed token comes back to the old socket while the new one connects.
    current = "t2";
    answer(current);
    await settle();
    held = false;
    again.accept();
    await settle();
    expect(again.sent).toEqual([
      { type: "auth", token: "t2" },
      { type: "join", topic: "clip-a" },
    ]);
  });

  it("starts no heartbeats for a socket that closed while its token was on its way", async () => {
    let answer: (token: string) => void = () => {};
    let held = false;
    const token = () =>
      held ? new Promise<string>((resolve) => (answer = resolve)) : Promise.resolve("t1");
    const { socket } = await connect(token);
    socket.drop(1006);
    held = true;
    await vi.advanceTimersByTimeAsync(longestReconnectWait(0));
    const slow = lastSocket();
    slow.accept(); // its token waits
    slow.drop(1006);
    answer("t1");
    held = false;
    await vi.advanceTimersByTimeAsync(longestReconnectWait(1));
    const healthy = lastSocket();
    healthy.accept();
    await settle();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(healthy.of("heartbeat")).toHaveLength(1);
    // A second timer would find that heartbeat without a reply, and drop a healthy connection.
    expect(healthy.closedWith).toBeNull();
  });

  it("keeps its heartbeats going when a token can't be had", async () => {
    let failing = false;
    const { socket } = await connect(async () => {
      if (failing) throw new Error("Offline");
      return "t1";
    });
    failing = true;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    const [beat] = socket.of("heartbeat");
    socket.hear({ type: "heartbeat", ref: beat?.ref ?? -1 });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(socket.of("heartbeat")).toHaveLength(2);
    expect(socket.closedWith).toBeNull();
  });
});
