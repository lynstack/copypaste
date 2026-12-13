import { parseDirectSignal, type DirectSignal } from "@copypaste/protocol/api";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHUNK_BYTES, WINDOW_BYTES } from "./file-wire";
import { GATHER_MS } from "./peer";
import { receiveDirect, type FileSaving, type ReceivingTransfer } from "./receive-transfer";
import { sendDirect, type SendingTransfer } from "./send-transfer";
import { FakeNetwork } from "./test/fake-peers";
import { RESTART_EVERY_MS } from "./transfer-core";
import { CONNECT_MS, RECOVER_MS, type TransferState } from "./transfer-state";

/** `length` bytes counting up modulo 251, so a chunk out of place shows; built a row at a time. */
function patterned(length: number): Uint8Array<ArrayBuffer> {
  const row = Uint8Array.from({ length: 251 }, (_, i) => i);
  const bytes = new Uint8Array(length);
  for (let at = 0; at < length; at += row.length) bytes.set(row.subarray(0, length - at), at);
  return bytes;
}

const FILE = patterned(3 * CHUNK_BYTES + 7);
const INFO = { name: "film.mp4", size: FILE.length, type: "video/mp4" };

/** The Web Crypto calls of both ends not answered yet, which take real time, however long. */
const cryptoInFlight = new Set<Promise<unknown>>();
const CRYPTO_CALLS = [
  "decrypt",
  "deriveBits",
  "digest",
  "encrypt",
  "exportKey",
  "generateKey",
  "importKey",
  "sign",
  "verify",
] as const;
beforeEach(() => {
  for (const name of CRYPTO_CALLS) {
    const call = crypto.subtle[name].bind(crypto.subtle) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    vi.spyOn(crypto.subtle, name).mockImplementation(((...args: unknown[]) => {
      const answer = call(...args);
      cryptoInFlight.add(answer);
      const done = () => void cryptoInFlight.delete(answer);
      answer.then(done, done);
      return answer;
    }) as never);
  }
});

/**
 * Lets every queued step of both ends run: messages and timers of 0, and the crypto calls each
 * makes, waited for until none is left, as a loaded machine answers them later.
 */
const settled = async () => {
  do {
    await Promise.allSettled(cryptoInFlight);
    for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  } while (cryptoInFlight.size > 0);
};

/**
 * Two devices on one clip's channel, the sender `alice` and the receiver `bob`, with every signal
 * checked as the channel's listener checks it, and `relay` free to change one on its way.
 */
function twoDevices(
  options: {
    saves?: boolean;
    relay?: (s: DirectSignal) => DirectSignal;
    stunUrls?: string[];
    /** What the invite told the receiver of the file. */
    info?: typeof INFO;
    save?: FileSaving["save"];
    /** The file sent: `FILE` by default. */
    file?: Uint8Array<ArrayBuffer> | File;
    /** Runs right after an end took `signal`, while the step it started awaits. */
    taken?: (
      signal: DirectSignal,
      ends: { sender: SendingTransfer; receiver: ReceivingTransfer },
    ) => void;
  } = {},
) {
  const network = new FakeNetwork();
  const states = { sender: [] as TransferState[], receiver: [] as TransferState[] };
  const saved: Uint8Array[] = [];
  const heard: DirectSignal[] = [];
  let receiver: ReceivingTransfer | null = null;
  let sender: SendingTransfer | null = null;
  const saving: FileSaving = {
    possible: async () => options.saves ?? true,
    save:
      options.save ??
      (async ({ stream }) => {
        const reader = stream.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          saved.push(value);
        }
      }),
  };
  /** Each end's presence key, which the page showing the clip in its tab has now. */
  const presence = { sender: "alice", receiver: "bob" };
  const invalid: unknown[] = [];
  const deliver = (signal: DirectSignal) => {
    const relayed = options.relay ? options.relay(signal) : signal;
    const parsed = parseDirectSignal(relayed.event, relayed.payload);
    // Sent all the same, as a channel does; `last` fails the test for it.
    if (!parsed) return invalid.push(relayed) > 0;
    heard.push(parsed);
    setTimeout(() => {
      if (parsed.event === "direct-invite" && parsed.payload.to === presence.receiver) {
        receiver = receiveDirect({
          id: parsed.payload.id,
          sender: { tabId: parsed.payload.from, presenceKey: parsed.payload.presenceKey },
          info: options.info ?? INFO,
          link: { tabId: "tab-b", presenceKey: () => presence.receiver, send: deliver },
          peers: network.peers(),
          stunUrls: options.stunUrls ?? [],
          saving,
          onState: (s) => states.receiver.push(s),
        });
        return;
      }
      const toReceiver = [presence.receiver, "tab-b"].includes(parsed.payload.to);
      if (toReceiver) receiver?.receive(parsed);
      else sender?.receive(parsed);
      if (sender && receiver) options.taken?.(parsed, { sender, receiver });
    }, 0);
    return true;
  };
  const start = () => {
    sender = sendDirect({
      id: "t-1",
      to: "bob",
      file:
        options.file instanceof File
          ? options.file
          : new File([options.file ?? FILE], INFO.name, { type: INFO.type }),
      link: { tabId: "tab-a", presenceKey: () => presence.sender, send: deliver },
      peers: network.peers(),
      stunUrls: options.stunUrls ?? [],
      invite: { encrypted: false, info: "e30=" },
      onState: (s) => states.sender.push(s),
    });
    return sender;
  };
  const last = (end: "sender" | "receiver") => {
    expect(invalid, "Signals the channel's listener refuses").toEqual([]);
    return defined(states[end].at(-1));
  };
  return {
    network,
    presence,
    states,
    saved,
    heard,
    start,
    last,
    get receiver(): ReceivingTransfer {
      return defined(receiver ?? undefined);
    },
    /** Both ends compare: the code each shows, and the sender's options. */
    async comparing() {
      await settled();
      const s = last("sender");
      const r = last("receiver");
      if (s.phase !== "comparing" || r.phase !== "comparing") throw new Error("Not comparing");
      return { senderCode: s.code, options: defined(s.options ?? undefined), receiverCode: r.code };
    },
  };
}

/** Starts a transfer and confirms it at both ends, its bytes held. */
async function held(options: Parameters<typeof twoDevices>[0] = {}) {
  const devices = twoDevices(options);
  const sender = devices.start();
  await settled();
  devices.receiver.accept();
  const { senderCode } = await devices.comparing();
  sender.hold(true);
  sender.choose(senderCode);
  devices.receiver.confirm();
  await settled();
  expect(devices.last("sender")).toMatchObject({ phase: "moving", held: true });
  const [senderEnd, receiverEnd] = devices.network.channels;
  return { devices, sender, senderEnd: defined(senderEnd), receiverEnd: defined(receiverEnd) };
}

/**
 * Under pinned time, lets both ends run until `end` reaches `phase`: their crypto settles in real
 * time, so each check runs due timers (`vi.waitFor`) without moving the clock.
 */
const reached = (
  devices: ReturnType<typeof twoDevices>,
  end: "sender" | "receiver",
  phase: TransferState["phase"],
) => vi.waitFor(() => expect(devices.last(end).phase).toBe(phase), { interval: 0, timeout: 5_000 });

/**
 * Pins time, then starts a transfer and confirms it at both ends, its bytes held unless `held`
 * is false.
 */
async function heldWhileMoving(options: { held?: boolean; save?: FileSaving["save"] } = {}) {
  vi.useFakeTimers();
  const devices = twoDevices({ save: options.save });
  const sender = devices.start();
  await vi.waitFor(() => devices.receiver, { interval: 0 });
  devices.receiver.accept();
  await reached(devices, "sender", "comparing");
  await reached(devices, "receiver", "comparing");
  const comparing = devices.last("sender");
  if (comparing.phase !== "comparing") throw new Error("Not comparing");
  sender.hold(options.held ?? true);
  sender.choose(comparing.code);
  devices.receiver.confirm();
  await reached(devices, "sender", "moving");
  await reached(devices, "receiver", "moving");
  return { devices, sender };
}

const savedBytes = (saved: Uint8Array[]) => Uint8Array.from(saved.flatMap((part) => [...part]));

describe("a direct transfer", () => {
  it("moves the file once both people confirmed the same code, and says so at both ends", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "waiting" });
    devices.receiver.accept();
    const { senderCode, options, receiverCode } = await devices.comparing();
    expect(senderCode).toBe(receiverCode);
    expect(options).toHaveLength(3);
    expect(options).toContain(senderCode);
    // No address was gathered, nor sent, before anyone confirmed.
    expect(devices.network.gathering).toEqual([]);
    sender.choose(senderCode);
    await settled();
    expect(devices.network.gathering).toHaveLength(1);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "done", total: FILE.length });
    expect(devices.last("receiver")).toEqual({ phase: "done", total: FILE.length });
    expect(savedBytes(devices.saved)).toEqual(FILE);
  });

  it("sends nothing past the invite's description over the channel but sealed boxes", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    const sent = JSON.stringify(devices.heard);
    expect(sent).not.toContain("192.0.2.");
    expect(sent).not.toContain(INFO.name);
    expect(devices.heard.map((s) => s.event)).toEqual([
      "direct-invite",
      "direct-accept",
      "direct-offer",
      "direct-answer",
      "direct-sealed",
      "direct-sealed",
    ]);
  });

  it("ends at both ends, gathering nothing, when the sender's person picks another code", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode, options } = await devices.comparing();
    sender.choose(defined(options.find((code) => code !== senderCode)));
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "mismatch", byPeer: false });
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "mismatch", byPeer: true });
    expect(devices.network.gathering).toEqual([]);
  });

  it("ends when the receiver's person says the codes differ", async () => {
    const devices = twoDevices();
    devices.start();
    await settled();
    devices.receiver.accept();
    await devices.comparing();
    devices.receiver.mismatch();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "mismatch", byPeer: true });
    expect(devices.network.gathering).toEqual([]);
  });

  it("refuses an answer a relay changed, before any code is shown", async () => {
    const relayKey = `B${"Q".repeat(86)}`;
    const devices = twoDevices({
      relay: (s) =>
        s.event === "direct-answer" ? { ...s, payload: { ...s.payload, publicKey: relayKey } } : s,
    });
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "mismatch", byPeer: false });
    expect(devices.states.sender.some((s) => s.phase === "comparing")).toBe(false);
  });

  it("tells the sender a receiver that can't save as it arrives can't take it", async () => {
    const devices = twoDevices({ saves: false });
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "unsupported", byPeer: true });
    expect(devices.last("receiver")).toEqual({
      phase: "ended",
      reason: "unsupported",
      byPeer: false,
    });
  });

  it("tells the sender the receiver's person declined", async () => {
    const devices = twoDevices();
    devices.start();
    await settled();
    devices.receiver.decline();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "declined", byPeer: true });
  });

  it("ignores an unsealed end claimed once both confirmed", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    sender.receive({
      event: "direct-end",
      payload: { id: "t-1", from: "tab-b", to: "tab-a", reason: "declined" },
    });
    expect(devices.last("sender")).toEqual({ phase: "done", total: FILE.length });
  });

  it("goes on after the connection drops and comes back, restarting ICE till it finds a way", async () => {
    const { devices, sender } = await heldWhileMoving();
    devices.network.drop();
    expect(devices.last("sender")).toMatchObject({ phase: "moving", reconnecting: true });
    expect(devices.last("receiver")).toMatchObject({ phase: "moving", reconnecting: true });
    // The first restart, off every network, found no way; the network comes back.
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    devices.network.heal();
    await vi.advanceTimersByTimeAsync(0);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", reconnecting: true });
    await vi.advanceTimersByTimeAsync(RESTART_EVERY_MS - GATHER_MS);
    // Each check moves the clock 1 ms: a timer set while others run waits at least that long.
    await vi.waitFor(() => expect(devices.last("sender")).toMatchObject({ reconnecting: false }), {
      interval: 1,
    });
    expect(devices.last("receiver")).toMatchObject({ phase: "moving", reconnecting: false });
    sender.hold(false);
    await reached(devices, "receiver", "done");
    expect(savedBytes(devices.saved)).toEqual(FILE);
  });

  it("ends as lost when the connection stays down RECOVER_MS", async () => {
    const { devices, sender } = await heldWhileMoving();
    sender.hold(false);
    devices.network.drop();
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", reconnecting: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "lost", byPeer: false });
  });

  it("ends as peer left when held RECOVER_MS, and the receiver hears it ended", async () => {
    const { devices } = await heldWhileMoving();
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", held: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "peerLeft", byPeer: false });
    // The cancel on the connection, or the sealed end over the channel, whichever comes first.
    await vi.runOnlyPendingTimersAsync();
    expect(devices.last("receiver")).toMatchObject({ phase: "ended", byPeer: true });
    expect(devices.saved).toEqual([]);
  });

  it("waits RECOVER_MS afresh each time it is held again", async () => {
    const { devices, sender } = await heldWhileMoving();
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    sender.hold(false);
    sender.hold(true);
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", held: true });
  });

  it("stops waiting for a route once the file moves", async () => {
    const { devices } = await heldWhileMoving();
    await vi.advanceTimersByTimeAsync(CONNECT_MS);
    expect(devices.last("sender")).toMatchObject({ phase: "moving" });
    expect(devices.last("receiver")).toMatchObject({ phase: "moving" });
  });

  it("tells each end the other's new presence key, even before the file moves", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    const told = { sender: devices.states.sender.length, receiver: devices.states.receiver.length };
    devices.presence.receiver = "bob-2";
    devices.receiver.moved();
    devices.presence.sender = "alice-2";
    sender.moved();
    await settled();
    expect(sender.to).toBe("bob-2");
    expect(devices.receiver.from).toBe("alice-2");
    expect(devices.states.sender).toHaveLength(told.sender + 1);
    expect(devices.states.receiver).toHaveLength(told.receiver + 1);
    // Addressed by their tabs, the two ends still reach each other.
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "done", total: FILE.length });
  });

  it("can tell no new presence key before the handshake, and says nothing", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    sender.moved();
    devices.receiver.moved();
    await settled();
    expect(devices.heard.map((h) => h.event)).toEqual(["direct-invite"]);
    expect(devices.last("sender")).toEqual({ phase: "waiting" });
  });

  it("ends at both ends when the sender cancels while the file moves", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.hold(true);
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    sender.cancel();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "canceled", byPeer: false });
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("asks the host's STUN servers at both ends", async () => {
    const devices = twoDevices({ stunUrls: ["stun:stun.example:3478"] });
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    await devices.comparing();
    expect(devices.network.connections.map((c) => c.config.iceServers)).toEqual([
      [{ urls: "stun:stun.example:3478" }],
      [{ urls: "stun:stun.example:3478" }],
    ]);
    sender.cancel();
  });

  it("tells each end how many bytes moved, and closes both connections once done", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    const moved = (end: "sender" | "receiver") =>
      devices.states[end].flatMap((s) => (s.phase === "moving" ? [s.bytes] : []));
    const steps = [0, CHUNK_BYTES, 2 * CHUNK_BYTES, 3 * CHUNK_BYTES, FILE.length];
    expect(moved("sender")).toEqual(steps);
    expect(moved("receiver")).toEqual(steps);
    expect(devices.states.sender.filter((s) => s.phase === "moving")[0]).toEqual({
      phase: "moving",
      bytes: 0,
      total: FILE.length,
      held: false,
      reconnecting: false,
    });
    expect(devices.network.connections.map((c) => c.closed)).toEqual([true, true]);
  });

  it("shows each end when the other's person confirmed first, and takes one choice only", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode, options } = await devices.comparing();
    devices.receiver.confirm();
    devices.receiver.confirm();
    await settled();
    expect(devices.last("sender")).toMatchObject({ confirmed: false, peerConfirmed: true });
    expect(devices.last("receiver")).toMatchObject({ confirmed: true, peerConfirmed: false });
    sender.choose(senderCode);
    sender.choose(defined(options.find((code) => code !== senderCode)));
    await settled();
    expect(devices.network.gathering).toHaveLength(2);
    expect(devices.last("sender")).toEqual({ phase: "done", total: FILE.length });
  });

  it("answers the invite once, however often its person accepts", async () => {
    const devices = twoDevices();
    devices.start();
    await settled();
    devices.receiver.accept();
    devices.receiver.accept();
    await devices.comparing();
    expect(devices.heard.filter((s) => s.event === "direct-accept")).toHaveLength(1);
  });

  it("ends at the receiver too when it hears an unsealed end before confirming", async () => {
    const devices = twoDevices();
    devices.start();
    await settled();
    devices.receiver.accept();
    await devices.comparing();
    devices.receiver.receive({
      event: "direct-end",
      payload: { id: "t-1", from: "tab-a", to: "tab-b", reason: "canceled" },
    });
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("ignores at the receiver an unsealed end claimed once its person confirmed", async () => {
    const { devices } = await held();
    devices.receiver.receive({
      event: "direct-end",
      payload: { id: "t-1", from: "tab-a", to: "tab-b", reason: "canceled" },
    });
    expect(devices.last("receiver")).toMatchObject({ phase: "moving" });
  });

  it.each<["sender" | "receiver", RTCSdpType]>([
    ["sender", "offer"],
    ["receiver", "answer"],
  ])("ends as failed at the %s when its browser's %s names no certificate", async (end, type) => {
    const devices = twoDevices();
    devices.network.rewrite = (sdp, made) => (made === type ? "v=0\r\n" : sdp);
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last(end)).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    const other = end === "sender" ? "receiver" : "sender";
    expect(devices.last(other)).toEqual({ phase: "ended", reason: "failed", byPeer: true });
  });

  it("ends as failed at the receiver when the offer it hears names no certificate", async () => {
    const devices = twoDevices({
      relay: (s) =>
        s.event === "direct-offer" ? { ...s, payload: { ...s.payload, sdp: "v=0" } } : s,
    });
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
  });

  it("refuses at the sender an answer that names no certificate, as a mismatch", async () => {
    const devices = twoDevices({
      relay: (s) =>
        s.event === "direct-answer" ? { ...s, payload: { ...s.payload, sdp: "v=0" } } : s,
    });
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "mismatch", byPeer: false });
  });

  it.each([
    ["name", { ...INFO, name: "other.mp4" }],
    ["size", { ...INFO, size: INFO.size + 1 }],
  ])("ends as a mismatch when the connection names another %s than the invite", async (_, info) => {
    const devices = twoDevices({ info });
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "mismatch", byPeer: false });
    expect(devices.saved).toEqual([]);
  });

  it("ends as failed when the sender sends more than the file's size", async () => {
    const { devices, senderEnd } = await held();
    senderEnd.send(new Uint8Array(FILE.length + 1));
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("ends as failed when binary data comes as anything but bytes", async () => {
    const { devices, receiverEnd } = await held();
    receiverEnd.dispatchEvent(new MessageEvent("message", { data: new Blob(["x"]) }));
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
  });

  it.each<[string, FileSaving["save"]]>([
    ["the save fails", async () => Promise.reject(new Error("Disk full"))],
    ["the save settles before the last byte", async () => {}],
    [
      "the save is canceled once every byte arrived, before it read the last",
      async ({ stream }) => {
        const reader = stream.getReader();
        await reader.read();
        // Every byte has arrived by now, held for the save to read.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await reader.cancel();
      },
    ],
  ])("ends as failed at both ends when %s", async (_, save) => {
    const devices = twoDevices({ save });
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it.each([
    ["before every byte went", 0, FILE.length],
    ["for another size", 1, 1],
  ])("ends as failed when the receiver says it is done %s", async (_, release, size) => {
    const { devices, sender, receiverEnd } = await held({ save: () => new Promise(() => {}) });
    if (release) {
      sender.hold(false);
      await settled();
    }
    receiverEnd.send(JSON.stringify({ t: "done", size }));
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
  });

  it("ends as lost at both ends when the connection closes while the file moves", async () => {
    const { devices, receiverEnd } = await held();
    receiverEnd.close();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "lost", byPeer: false });
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "lost", byPeer: false });
  });

  it("tells the sender when the receiver cancels while the file moves", async () => {
    const { devices } = await held();
    devices.receiver.cancel();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("goes through each phase in order at both ends", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    await devices.comparing();
    const first = { confirmed: false, peerConfirmed: false };
    expect(devices.states.sender.slice(0, 3)).toEqual([
      { phase: "waiting" },
      { phase: "connecting" },
      expect.objectContaining({ phase: "comparing", ...first }),
    ]);
    expect(devices.states.receiver).toEqual([
      { phase: "waiting" },
      { phase: "connecting" },
      expect.objectContaining({ phase: "comparing", options: null, ...first }),
    ]);
    sender.cancel();
  });

  it.each([
    ["the sender, as the receiver accepts", "direct-accept", "sender"],
    ["the sender, as the receiver answers", "direct-answer", "sender"],
    ["the receiver, as the sender offers", "direct-offer", "receiver"],
  ] as const)("goes no further once %s cancels", async (_, event, who) => {
    const devices = twoDevices({
      taken: (signal, ends) => {
        if (signal.event === event) ends[who].cancel();
      },
    });
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    const events = devices.heard.map((s) => s.event);
    expect(events.slice(events.indexOf(event) + 1)).toEqual(["direct-end"]);
    expect(devices.network.connections.every((c) => c.closed)).toBe(true);
    expect(devices.last(who)).toEqual({ phase: "ended", reason: "canceled", byPeer: false });
  });

  it("goes no further once the receiver declines while it accepts", async () => {
    const devices = twoDevices();
    devices.start();
    await settled();
    devices.receiver.accept();
    devices.receiver.decline();
    await settled();
    expect(devices.heard.map((s) => s.event)).toEqual(["direct-invite", "direct-end"]);
  });

  it("tells the receiver when the sender cancels before it answers", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    sender.cancel();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("takes each step's signal once, and none before its step", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    const box = { box: "AAAA" };
    // Before the receiver accepted: an offer, and boxes at both ends, come too soon.
    devices.receiver.receive({
      event: "direct-offer",
      payload: { id: "t-1", from: "tab-a", to: "tab-b", sdp: "v=0", publicKey: "BQ" },
    });
    devices.receiver.receive({
      event: "direct-sealed",
      payload: { id: "t-1", from: "tab-a", to: "tab-b", ...box },
    });
    sender.receive({
      event: "direct-sealed",
      payload: { id: "t-1", from: "tab-b", to: "tab-a", ...box },
    });
    sender.receive({
      event: "direct-answer",
      payload: { id: "t-1", from: "tab-b", to: "tab-a", sdp: "v=0", publicKey: "BQ", nonce: "AA" },
    });
    sender.receive({
      event: "direct-end",
      payload: { id: "t-2", from: "tab-b", to: "tab-a", reason: "declined" },
    });
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    const offer = defined(devices.heard.find((s) => s.event === "direct-offer"));
    const answer = defined(devices.heard.find((s) => s.event === "direct-answer"));
    const accepted = defined(devices.heard.find((s) => s.event === "direct-accept"));
    const states = devices.states.sender.length;
    devices.receiver.receive(offer);
    sender.receive(answer);
    sender.receive(accepted);
    await settled();
    expect(devices.network.connections).toHaveLength(2);
    expect(devices.states.sender).toHaveLength(states);
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "done", total: FILE.length });
  });

  it("ignores signals of another transfer, and those another end takes", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    await devices.comparing();
    const end = { from: "tab-a", to: "tab-b", reason: "canceled" } as const;
    devices.receiver.receive({ event: "direct-end", payload: { id: "t-2", ...end } });
    devices.receiver.receive({
      event: "direct-accept",
      payload: { id: "t-1", from: "tab-a", to: "tab-b", presenceKey: "p", commitment: "c" },
    });
    sender.receive({
      event: "direct-offer",
      payload: { id: "t-1", from: "tab-b", to: "tab-a", sdp: "v=0", publicKey: "BQ" },
    });
    await settled();
    expect(devices.last("receiver")).toMatchObject({ phase: "comparing" });
    expect(devices.last("sender")).toMatchObject({ phase: "comparing" });
    sender.cancel();
  });

  it("ignores control messages it can't read, and a second file", async () => {
    const { devices, sender, senderEnd, receiverEnd } = await held();
    senderEnd.send("nonsense");
    senderEnd.send(JSON.stringify({ t: "file", info: { ...INFO, name: "second.bin" } }));
    receiverEnd.send("nonsense");
    sender.hold(false);
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "done", total: FILE.length });
    expect(devices.last("receiver")).toEqual({ phase: "done", total: FILE.length });
  });

  it("starts the receiver's bytes at none, neither held nor reconnecting", async () => {
    const { devices } = await held();
    expect(devices.last("receiver")).toEqual({
      phase: "moving",
      bytes: 0,
      total: FILE.length,
      held: false,
      reconnecting: false,
    });
  });

  it("moves a file larger than the sender may run ahead, as the receiver acknowledges", async () => {
    const big = patterned(WINDOW_BYTES + CHUNK_BYTES);
    const devices = twoDevices({ info: { ...INFO, size: big.length }, file: big });
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await vi.waitFor(
      () => expect(devices.last("sender")).toEqual({ phase: "done", total: big.length }),
      { interval: 0, timeout: 5_000 },
    );
  });

  it("ends as failed when the file can't be read", async () => {
    const unreadable = Object.assign(new File([FILE], INFO.name, { type: INFO.type }), {
      stream: () => new ReadableStream({ pull: (c) => c.error(new Error("Gone")) }),
    });
    const devices = twoDevices({ file: unreadable });
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "canceled", byPeer: true });
  });

  it("doesn't give up on a receiver that stays, however long its save takes", async () => {
    const { devices } = await heldWhileMoving({ held: false, save: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(RECOVER_MS);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", bytes: FILE.length });
  });

  it("shows when it holds the bytes, and waits from the first hold, not one held again", async () => {
    const { devices, sender } = await heldWhileMoving({
      held: false,
      save: () => new Promise(() => {}),
    });
    sender.hold(true);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", held: true });
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    sender.hold(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "peerLeft", byPeer: false });
  });

  it("ends as no route CONNECT_MS after both confirmed, restarting nothing meanwhile", async () => {
    vi.useFakeTimers();
    const devices = twoDevices();
    devices.network.reachable = false;
    const sender = devices.start();
    await vi.waitFor(() => devices.receiver, { interval: 0 });
    devices.receiver.accept();
    await reached(devices, "sender", "comparing");
    await reached(devices, "receiver", "comparing");
    const s = devices.last("sender");
    if (s.phase !== "comparing") throw new Error("Not comparing");
    sender.choose(s.code);
    devices.receiver.confirm();
    // Each side opens the other's confirmation with Web Crypto, which fake timers don't drive.
    for (const side of ["sender", "receiver"] as const) {
      await vi.waitFor(
        () => expect(devices.last(side)).toMatchObject({ confirmed: true, peerConfirmed: true }),
        { interval: 0 },
      );
    }
    devices.network.drop();
    await vi.advanceTimersByTimeAsync(CONNECT_MS - 1);
    expect(devices.last("sender").phase).toBe("comparing");
    expect(devices.network.gathering).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "noRoute", byPeer: false });
  });

  it("ignores a box heard again, or one before its handshake", async () => {
    const devices = twoDevices();
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.hold(true);
    sender.choose(senderCode);
    devices.receiver.confirm();
    await settled();
    for (const box of devices.heard.filter((s) => s.event === "direct-sealed")) {
      if (box.payload.to === "tab-b") devices.receiver.receive(box);
      else sender.receive(box);
    }
    await settled();
    expect(devices.last("sender")).toMatchObject({ phase: "moving" });
    expect(devices.last("receiver")).toMatchObject({ phase: "moving" });
  });

  it("ends as failed when the receiver's browser answers with another certificate", async () => {
    const devices = twoDevices();
    devices.network.rewrite = (sdp, type) =>
      type === "answer" ? sdp.replace(/sha-256 [0-9A-F:]+/, `sha-256 ${"AB:".repeat(31)}AB`) : sdp;
    devices.start();
    await settled();
    devices.receiver.accept();
    await settled();
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "failed", byPeer: false });
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "failed", byPeer: true });
  });

  it("stops every wait once it no longer holds the bytes, however often it was held", async () => {
    const { devices, sender } = await heldWhileMoving({
      held: false,
      save: () => new Promise(() => {}),
    });
    sender.hold(true);
    sender.hold(true);
    sender.hold(false);
    await vi.advanceTimersByTimeAsync(RECOVER_MS);
    expect(devices.last("sender")).toMatchObject({ phase: "moving", held: false });
  });

  it("waits CONNECT_MS for a route from when both people confirmed, not one", async () => {
    vi.useFakeTimers();
    const devices = twoDevices();
    const sender = devices.start();
    await vi.waitFor(() => devices.receiver, { interval: 0 });
    devices.receiver.accept();
    await reached(devices, "sender", "comparing");
    await reached(devices, "receiver", "comparing");
    const s = devices.last("sender");
    if (s.phase !== "comparing") throw new Error("Not comparing");
    sender.choose(s.code);
    await vi.waitFor(() => expect(devices.network.gathering).toHaveLength(1), { interval: 0 });
    await vi.waitFor(
      () => expect(devices.last("receiver")).toMatchObject({ peerConfirmed: true }),
      { interval: 0 },
    );
    await vi.advanceTimersByTimeAsync(CONNECT_MS + 1);
    expect(devices.last("sender")).toMatchObject({ phase: "comparing", confirmed: true });
    expect(devices.last("receiver")).toMatchObject({ phase: "comparing", confirmed: false });
    devices.receiver.confirm();
    await vi.waitFor(() => expect(devices.last("sender").phase).toBe("done"), { interval: 1 });
  });

  it.each([
    ["picks another code", "mismatch"],
    ["cancels", "canceled"],
  ] as const)(
    "tells a receiver that confirmed when the sender's person %s, sealed",
    async (action, reason) => {
      const devices = twoDevices();
      devices.network.reachable = false;
      const sender = devices.start();
      await settled();
      devices.receiver.accept();
      const { senderCode, options } = await devices.comparing();
      devices.receiver.confirm();
      await settled();
      if (action === "cancels") sender.cancel();
      else sender.choose(defined(options.find((code) => code !== senderCode)));
      await settled();
      expect(devices.last("receiver")).toEqual({ phase: "ended", reason, byPeer: true });
    },
  );

  it("ends as peer left when the receiver stays away RECOVER_MS before it answers", async () => {
    vi.useFakeTimers();
    const devices = twoDevices();
    const sender = devices.start();
    sender.hold(true);
    await vi.advanceTimersByTimeAsync(RECOVER_MS - 1);
    expect(devices.last("sender")).toEqual({ phase: "waiting" });
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "peerLeft", byPeer: false });
  });

  it("tells a sender that confirmed when the receiver's person says the codes differ, sealed", async () => {
    const devices = twoDevices();
    devices.network.reachable = false;
    const sender = devices.start();
    await settled();
    devices.receiver.accept();
    const { senderCode } = await devices.comparing();
    sender.choose(senderCode);
    await settled();
    devices.receiver.mismatch();
    await settled();
    expect(devices.last("sender")).toEqual({ phase: "ended", reason: "mismatch", byPeer: true });
  });

  it("waits CONNECT_MS at the end whose person confirmed last, too", async () => {
    vi.useFakeTimers();
    const devices = twoDevices();
    devices.network.reachable = false;
    const sender = devices.start();
    await vi.waitFor(() => devices.receiver, { interval: 0 });
    devices.receiver.accept();
    await reached(devices, "sender", "comparing");
    await reached(devices, "receiver", "comparing");
    const s = devices.last("sender");
    if (s.phase !== "comparing") throw new Error("Not comparing");
    sender.choose(s.code);
    await vi.waitFor(
      () => expect(devices.last("receiver")).toMatchObject({ peerConfirmed: true }),
      { interval: 0 },
    );
    devices.receiver.confirm();
    await vi.advanceTimersByTimeAsync(CONNECT_MS - 1);
    expect(devices.last("receiver")).toMatchObject({ phase: "comparing" });
    await vi.advanceTimersByTimeAsync(1);
    expect(devices.last("receiver")).toEqual({ phase: "ended", reason: "noRoute", byPeer: false });
  });
});
