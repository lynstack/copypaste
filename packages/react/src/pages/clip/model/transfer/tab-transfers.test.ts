// @vitest-environment jsdom
import type { DirectSignal } from "@copypaste/protocol/api";
import { defined } from "@copypaste/vitest-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as SharedTransfer from "#/shared/direct-transfer";
import {
  describedFile,
  describeFile,
  type ReceivingTransfer,
  type SendingTransfer,
  type TransferState,
} from "#/shared/direct-transfer";
import { MAX_WAITING_INVITES, TabTransfers, type ShowingPage } from "./tab-transfers";
import type { HistoryClip, HistoryItem } from "./transfer-history";

/** Each transfer the tab started, with what it was started with and what was asked of it. */
const started = vi.hoisted(() => ({
  sending: [] as { options: Record<string, unknown>; calls: string[]; to: string }[],
  receiving: [] as { options: Record<string, unknown>; calls: string[] }[],
  /** Every transfer's `onState`, so each test ends what it started. */
  all: [] as ((state: unknown) => void)[],
}));

// The engine's transfers stand in as records of what the tab asked of them; their own tests
// cover what they do.
vi.mock("#/shared/direct-transfer", async (actual) => ({
  ...(await actual<typeof SharedTransfer>()),
  sendDirect: (options: Record<string, unknown> & { id: string; to: string }) => {
    const record = { options, calls: [] as string[], to: options.to };
    started.sending.push(record);
    started.all.push(options.onState as (state: unknown) => void);
    const call =
      (name: string) =>
      (...args: unknown[]) =>
        void record.calls.push([name, ...args].join(" "));
    return {
      id: options.id,
      get to() {
        return record.to;
      },
      receive: (s: DirectSignal) => record.calls.push(`receive ${s.event}`),
      choose: call("choose"),
      hold: call("hold"),
      cancel: call("cancel"),
      moved: call("moved"),
    } satisfies SendingTransfer;
  },
  receiveDirect: (
    options: Record<string, unknown> & { id: string; sender: { presenceKey: string } },
  ) => {
    const record = { options, calls: [] as string[] };
    started.receiving.push(record);
    started.all.push(options.onState as (state: unknown) => void);
    const call = (name: string) => () => void record.calls.push(name);
    return {
      id: options.id,
      from: options.sender.presenceKey,
      receive: (s: DirectSignal) => record.calls.push(`receive ${s.event}`),
      accept: call("accept"),
      decline: call("decline"),
      confirm: call("confirm"),
      mismatch: call("mismatch"),
      cancel: call("cancel"),
      moved: call("moved"),
    } satisfies ReceivingTransfer;
  },
}));

let ids = 0;

function tab() {
  started.sending.length = 0;
  started.receiving.length = 0;
  const kept = new Map<string, { clip: HistoryClip; items: HistoryItem[] }>();
  const watching = { count: 0 };
  const keptFor = (clip: HistoryClip) => {
    const found = kept.get(clip.slug);
    return found?.clip.createdAt === clip.createdAt ? [...found.items] : [];
  };
  const transfers = new TabTransfers("name", {
    peers: { certificate: async () => ({}) as RTCCertificate, connection: () => ({}) as never },
    stunUrls: () => ["stun:stun.example"],
    saving: { possible: async () => true, save: async () => {} },
    newId: () => `id-${++ids}`,
    history: {
      load: async (clip) => keptFor(clip),
      update: async (clip, change) => {
        const items = change(keptFor(clip));
        if (items === null) return false;
        if (items.length === 0) kept.delete(clip.slug);
        else kept.set(clip.slug, { clip, items: [...items] });
        return true;
      },
      watch: () => {
        watching.count++;
        return () => void watching.count--;
      },
    },
    now: () => 1000,
  });
  const sent: DirectSignal[] = [];
  const page = (over: Partial<ShowingPage> = {}): ShowingPage => ({
    clip: "clip-1",
    presenceKey: "me",
    send: (s) => sent.push(s) > 0,
    key: null,
    expiresAt: null,
    keptDays: null,
    encrypted: false,
    deviceName: (key) => `${key} browser`,
    ...over,
  });
  return { transfers, sent, page, kept, watching };
}

const FILE = new File(["hello"], "a.txt", { type: "text/plain" });

/** An invite to `to`, describing `FILE`, as another device sends it. */
async function invite(id: string, to = "me", key: CryptoKey | null = null): Promise<DirectSignal> {
  const info = await describeFile(id, { name: "b.bin", size: 9, type: "" }, key);
  return {
    event: "direct-invite",
    payload: { id, from: "tab-other", to, presenceKey: "other", ...info },
  };
}

const stateOf = (record: { options: Record<string, unknown> }) =>
  record.options.onState as (state: TransferState) => void;

// Each transfer left active holds the tab's leave guard, which every test shares.
afterEach(() => {
  for (const tell of started.all.splice(0))
    tell({ phase: "ended", reason: "canceled", byPeer: false });
});

describe("TabTransfers", () => {
  it("sends through the page that shows the clip, described as the invite says", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    const [sending] = started.sending;
    expect(defined(sending).options).toMatchObject({
      to: "them",
      stunUrls: ["stun:stun.example"],
      invite: { encrypted: false },
    });
    expect(transfers.list).toEqual([
      expect.objectContaining({
        role: "sending",
        peer: "them",
        file: { name: "a.txt", size: 5, type: "text/plain" },
        state: { phase: "waiting" },
      }),
    ]);
  });

  it("sends nothing while no page shows the clip", async () => {
    const { transfers, page } = tab();
    const hide = transfers.show(page());
    hide();
    await transfers.send("them", FILE);
    expect(started.sending).toEqual([]);
  });

  it("takes an invite to this page, opened under the clip's key, and routes its signals", async () => {
    const { transfers, page } = tab();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    transfers.show(page({ key: { keyId: "k1", key } }));
    transfers.heard(await invite("t-1", "me", key));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    expect(transfers.list).toEqual([
      expect.objectContaining({
        id: "t-1",
        role: "receiving",
        peer: "other",
        file: { name: "b.bin", size: 9, type: "" },
      }),
    ]);
    const offer = {
      event: "direct-end",
      payload: { id: "t-1", from: "tab-other", to: transfers.address, reason: "canceled" },
    } as const;
    transfers.heard(offer);
    transfers.heard({ ...offer, payload: { ...offer.payload, id: "t-9" } });
    expect(defined(started.receiving[0]).calls).toEqual(["receive direct-end"]);
  });

  it.each([
    ["to another page", async () => invite("t-1", "someone")],
    [
      "it can't read",
      async () =>
        ({
          ...(await invite("t-1")),
          payload: { ...(await invite("t-1")).payload, encrypted: true },
        }) as DirectSignal,
    ],
  ])("ignores an invite %s", async (_, made) => {
    const { transfers, page } = tab();
    transfers.show(page());
    transfers.heard(await made());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started.receiving).toEqual([]);
  });

  it(`shows MAX_WAITING_INVITES unanswered invites at most, each once`, async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    for (let i = 0; i <= MAX_WAITING_INVITES; i++) transfers.heard(await invite(`t-${i}`));
    transfers.heard(await invite("t-0"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started.receiving).toHaveLength(MAX_WAITING_INVITES);
  });

  it("tells each transfer the tab's new presence key, and ends those of another clip", async () => {
    const { transfers, page } = tab();
    const hide = transfers.show(page());
    await transfers.send("them", FILE);
    hide();
    transfers.show(page({ presenceKey: "me-2" }));
    expect(defined(started.sending[0]).calls).toEqual(["moved"]);
    transfers.show(page({ presenceKey: "me-2" }));
    expect(defined(started.sending[0]).calls).toEqual(["moved"]);
    transfers.show(page({ presenceKey: "me-2", clip: "clip-2" }));
    expect(defined(started.sending[0]).calls).toEqual(["moved", "cancel"]);
  });

  it("holds what goes to a device not listed, and lets it go once it is", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.present(["me"]);
    transfers.present(["me", "them"]);
    expect(defined(started.sending[0]).calls).toEqual(["hold true", "hold false"]);
  });

  it("passes on each answer to the transfer it is for, and dismisses only an ended one", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.heard(await invite("t-1"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    const [sendingId, receivingId] = transfers.list.map((e) => e.id);
    for (const action of ["accept", "decline", "confirm", "mismatch", "cancel"] as const) {
      transfers.act(defined(receivingId), { do: action });
    }
    transfers.act(defined(receivingId), { do: "choose", code: "1" });
    transfers.act(defined(sendingId), { do: "choose", code: "123456" });
    transfers.act(defined(sendingId), { do: "mismatch" });
    transfers.act(defined(sendingId), { do: "accept" });
    transfers.act(defined(sendingId), { do: "dismiss" });
    expect(defined(started.receiving[0]).calls).toEqual([
      "accept",
      "decline",
      "confirm",
      "mismatch",
      "cancel",
    ]);
    expect(defined(started.sending[0]).calls).toEqual(["choose 123456", "choose "]);
    expect(transfers.list).toHaveLength(2);
    transfers.act(defined(sendingId), { do: "retry" });
    transfers.act(defined(receivingId), { do: "retry" });
    expect(started.sending).toHaveLength(1);
    stateOf(defined(started.sending[0]))({ phase: "ended", reason: "canceled", byPeer: false });
    // Only Try again sends an ended transfer's file again.
    transfers.act(defined(sendingId), { do: "choose", code: "123456" });
    transfers.act(defined(sendingId), { do: "mismatch" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started.sending).toHaveLength(1);
    transfers.act(defined(sendingId), { do: "dismiss" });
    expect(transfers.list.map((e) => e.id)).toEqual([receivingId]);
  });

  it("tells its listeners each change, the same list in between", async () => {
    const { transfers, page } = tab();
    const heard = vi.fn();
    transfers.show(page());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stop = transfers.subscribe(heard);
    await transfers.send("them", FILE);
    const list = transfers.list;
    expect(transfers.list).toBe(list);
    stateOf(defined(started.sending[0]))({ phase: "connecting" });
    expect(transfers.list[0]?.state).toEqual({ phase: "connecting" });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    stateOf(defined(started.sending[0]))({ phase: "waiting" });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("asks before the tab closes while a transfer is active, and not once it ended", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    const asked = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(asked()).toBe(true);
    stateOf(defined(started.sending[0]))({ phase: "done", total: 5 });
    expect(asked()).toBe(false);
  });

  it("sends an ended transfer's file to the same device again, in place of it", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    const [first] = transfers.list;
    stateOf(defined(started.sending[0]))({ phase: "ended", reason: "noRoute", byPeer: false });
    transfers.act(defined(first).id, { do: "retry" });
    await vi.waitFor(() => expect(started.sending).toHaveLength(2));
    expect(defined(started.sending[1]).options).toMatchObject({ to: "them", file: FILE });
    expect(transfers.list.map((e) => e.id)).not.toContain(defined(first).id);
  });

  it("names the device each transfer is with as its transfer has it now", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.heard(await invite("t-1"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    const sending = defined(started.sending[0]);
    sending.to = "them-2";
    stateOf(sending)({ phase: "connecting" });
    stateOf(defined(started.receiving[0]))({ phase: "connecting" });
    expect(transfers.list.map((e) => [e.peer, e.peerName])).toEqual([
      ["them-2", "them-2 browser"],
      ["other", "other browser"],
    ]);
  });

  it("keeps the name a device had once it is no longer listed", async () => {
    const { transfers, page } = tab();
    const listed = new Set(["them"]);
    transfers.show(page({ deviceName: (key) => (listed.has(key) ? `${key} browser` : null) }));
    await transfers.send("them", FILE);
    listed.clear();
    stateOf(defined(started.sending[0]))({ phase: "connecting" });
    expect(transfers.list.map((e) => e.peerName)).toEqual(["them browser"]);
  });

  it("seals what an invite says of its file under the clip's key", async () => {
    const { transfers, page } = tab();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    transfers.show(page({ key: { keyId: "k1", key } }));
    await transfers.send("them", FILE);
    const { invite: sealed, id } = defined(started.sending[0]).options as {
      invite: { encrypted: boolean; info: string };
      id: string;
    };
    expect(sealed.encrypted).toBe(true);
    expect(await describedFile(id, sealed, key)).toEqual({
      name: "a.txt",
      size: 5,
      type: "text/plain",
    });
  });

  it("starts nothing once no page shows the clip, the invite or the file read meanwhile", async () => {
    const { transfers, page } = tab();
    const hide = transfers.show(page());
    transfers.heard(await invite("t-1"));
    const sending = transfers.send("them", FILE);
    hide();
    await expect(sending).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([started.sending, started.receiving]).toEqual([[], []]);
  });

  it("holds only what it sends, and takes an answer for no transfer as nothing", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    transfers.heard(await invite("t-1"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    transfers.present([]);
    transfers.act("t-9", { do: "cancel" });
    expect(defined(started.receiving[0]).calls).toEqual([]);
  });

  it("cancels what it sends when the person asks", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.act(defined(transfers.list[0]).id, { do: "cancel" });
    expect(defined(started.sending[0]).calls).toEqual(["cancel"]);
  });

  it("counts toward MAX_WAITING_INVITES only invites still unanswered", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    for (let i = 0; i < MAX_WAITING_INVITES; i++) await transfers.send(`them-${i}`, FILE);
    for (let i = 0; i < MAX_WAITING_INVITES; i++) transfers.heard(await invite(`t-${i}`));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(MAX_WAITING_INVITES));
    stateOf(defined(started.receiving[0]))({ phase: "connecting" });
    transfers.heard(await invite("t-next"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(MAX_WAITING_INVITES + 1));
  });

  it("starts nothing for a clip the tab no longer shows once the invite or the file was read", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    const heard = await invite("t-1");
    transfers.heard(heard);
    const sending = transfers.send("them", FILE);
    transfers.show(page({ clip: "clip-2" }));
    await sending;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([started.sending, started.receiving]).toEqual([[], []]);
  });

  it("signals through no page once none shows the clip, and says it didn't go", async () => {
    const { transfers, page, sent } = tab();
    const hide = transfers.show(page());
    await transfers.send("them", FILE);
    const link = defined(started.sending[0]).options.link as SharedTransfer.SignalLink;
    expect(link.presenceKey()).toBe("me");
    hide();
    const signal = {
      event: "direct-end",
      payload: { id: "x", from: "a", to: "b", reason: "canceled" },
    } as const;
    expect([link.presenceKey(), link.send(signal)]).toEqual(["", false]);
    expect(sent).toEqual([]);
  });

  it("holds again by the device a transfer goes to now, as its key changes", async () => {
    const { transfers, page } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    const sending = defined(started.sending[0]);
    stateOf(sending)({ phase: "connecting" });
    expect(sending.calls).toEqual([]);
    transfers.present(["me", "them-2"]);
    sending.to = "them-2";
    stateOf(sending)({ phase: "connecting" });
    expect(sending.calls).toEqual(["hold true", "hold false"]);
  });

  it(`counts invites still being read toward MAX_WAITING_INVITES`, async () => {
    const { transfers, page } = tab();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    transfers.show(page({ key: { keyId: "k1", key } }));
    const invites = await Promise.all(
      Array.from({ length: MAX_WAITING_INVITES + 3 }, (_, i) => invite(`t-${i}`, "me", key)),
    );
    for (const heard of invites) transfers.heard(heard);
    transfers.heard(defined(invites[0]));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(MAX_WAITING_INVITES));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started.receiving).toHaveLength(MAX_WAITING_INVITES);
  });

  it("keeps each transfer that ended in the clip's history, once, but an invite declined here", async () => {
    const { transfers, page, kept } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.heard(await invite("t-1"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    stateOf(defined(started.sending[0]))({ phase: "done", total: 5 });
    stateOf(defined(started.sending[0]))({ phase: "done", total: 5 });
    stateOf(defined(started.receiving[0]))({ phase: "ended", reason: "declined", byPeer: false });
    expect(transfers.history).toHaveLength(1);
    const item = {
      role: "sending",
      name: "a.txt",
      size: 5,
      peer: "them browser",
      at: 1000,
      outcome: "done",
    };
    expect(transfers.history).toEqual([expect.objectContaining(item)]);
    await vi.waitFor(() =>
      expect(kept.get("name")?.items).toEqual([expect.objectContaining(item)]),
    );
    expect(kept.get("name")?.clip).toMatchObject({ createdAt: "clip-1", key: null });
  });

  it("keeps what a receiver took or lost, and what the device asked declined", async () => {
    const { transfers, page } = tab();
    transfers.show(page({ deviceName: () => null }));
    await transfers.send("them", FILE);
    transfers.heard(await invite("t-1"));
    await vi.waitFor(() => expect(started.receiving).toHaveLength(1));
    stateOf(defined(started.sending[0]))({ phase: "ended", reason: "declined", byPeer: true });
    stateOf(defined(started.receiving[0]))({ phase: "ended", reason: "lost", byPeer: false });
    expect(transfers.history.map((h) => [h.role, h.outcome, h.peer])).toEqual([
      ["sending", "declined", ""],
      ["receiving", "lost", ""],
    ]);
  });

  it("loads the history kept for the clip shown, and none of another clip's", async () => {
    const { transfers, page, kept } = tab();
    const item = {
      id: "old",
      role: "receiving",
      name: "b",
      size: 1,
      peer: "x",
      at: 1,
      outcome: "done",
    } as const;
    kept.set("name", {
      clip: { slug: "name", createdAt: "clip-1", until: null, encrypted: false, key: null },
      items: [item],
    });
    transfers.show(page());
    await vi.waitFor(() => expect(transfers.history).toEqual([item]));
    transfers.show(page({ presenceKey: "me-2" }));
    expect(transfers.history).toEqual([item]);
    transfers.show(page({ clip: "clip-2" }));
    await vi.waitFor(() => expect(transfers.history).toEqual([]));
  });

  it("keeps no transfer of a clip in the history of the clip shown after it", async () => {
    const { transfers, page, kept } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    transfers.show(page({ clip: "clip-2" }));
    // The transfer ends as the tab shows another clip, which cancels it.
    stateOf(defined(started.sending[0]))({ phase: "ended", reason: "canceled", byPeer: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([transfers.history, kept.get("name")?.items ?? []]).toEqual([[], []]);
  });

  it.each([
    ["the clip's expiry", { expiresAt: "2026-01-01T00:00:00.000Z" }, Date.parse("2026-01-01")],
    ["a clip kept while in use, as long as it lasts", { keptDays: 7 }, 1000 + 7 * 86_400_000],
    ["nothing known yet", {}, null],
  ])("keeps the history until %s", async (_, over, until) => {
    const { transfers, page, kept } = tab();
    transfers.show(page(over));
    await transfers.send("them", FILE);
    stateOf(defined(started.sending[0]))({ phase: "done", total: 5 });
    await vi.waitFor(() => expect(kept.get("name")?.clip.until).toBe(until));
  });

  it("follows other tabs' changes to the history only while a page shows the clip", () => {
    const { transfers, page, watching } = tab();
    const hide = transfers.show(page());
    expect(watching.count).toBe(1);
    const hideOld = transfers.show(page({ presenceKey: "me-2" }));
    hide();
    expect(watching.count).toBe(1);
    hideOld();
    expect(watching.count).toBe(0);
  });

  it("forgets the history when the person clears it", async () => {
    const { transfers, page, kept } = tab();
    transfers.show(page());
    await transfers.send("them", FILE);
    stateOf(defined(started.sending[0]))({ phase: "ended", reason: "failed", byPeer: false });
    transfers.clearHistory();
    expect(transfers.history).toEqual([]);
    await vi.waitFor(() => expect(kept.has("name")).toBe(false));
  });
});
