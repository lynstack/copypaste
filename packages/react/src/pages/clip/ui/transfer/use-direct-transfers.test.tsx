// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { siteLimits } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { say } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { DirectFiles, showsDirectFiles } from "./direct-files";
import { TransferCard } from "./transfer-views";
import { useDirectTransfers } from "./use-direct-transfers";
import type { ClipSessionHandle } from "../../model/session/use-clip-session";
import type { TransferEntry } from "../../model/transfer/tab-transfers";
import type { HistoryItem } from "../../model/transfer/transfer-history";

const device = (key: string): ChannelDevice => ({
  key,
  device: `${key} browser`,
  joinedAt: 0,
  typing: false,
  owner: false,
});

/** A page's handle as the hook reads it: a clip live sync runs on, unless `extra` says not. */
function handle(extra: {
  burnAfterRead?: boolean;
  /** No clip yet: a free name, whose new clip burns after reading or not (`burnAfterRead`). */
  free?: boolean;
  status?: string;
  readOnly?: boolean;
  entries?: TransferEntry[];
  history?: HistoryItem[];
  devices?: ChannelDevice[];
}) {
  const sent: [string, string][] = [];
  const transfers = {
    send: async (key: string, file: File) => void sent.push([key, file.name]),
    act: vi.fn(),
    clearHistory: vi.fn(),
  };
  const value = {
    session: { inTab: { transfers } },
    view: {
      clip: extra.free ? null : { burnAfterRead: extra.burnAfterRead ?? false },
      burnForNewClip: extra.free ? (extra.burnAfterRead ?? false) : false,
      readOnly: extra.readOnly ?? false,
    },
    channel: {
      status: extra.status ?? "live",
      devices: extra.devices ?? [device("me"), device("them")],
      presenceKey: "me",
    },
    transfers: { entries: extra.entries ?? [], history: extra.history ?? [] },
  } as unknown as ClipSessionHandle;
  return { value, sent, transfers };
}

const sized = (name: string, bytes: number) => new File([new Uint8Array(bytes)], name);

describe("useDirectTransfers", () => {
  it.each([
    ["a clip live sync runs on", {}, true],
    ["a clip that burns after reading", { burnAfterRead: true }, false],
    ["live sync down", { status: "offline" }, false],
    ["a page that can't write", { readOnly: true }, false],
  ])("offers sending directly on %s: %s", (_, extra, offered) => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const { result } = renderHook(() => useDirectTransfers(handle(extra).value));
    expect(result.current.offered).toBe(offered);
    expect(result.current.noWebRtc).toBe(false);
  });

  // [case, handle, shown, why it is blocked, or null where it is offered]
  it.each([
    ["a clip live sync runs on", {}, true, null],
    [
      "live sync down for now",
      { status: "offline" },
      true,
      "Sending directly waits for live sync to connect.",
    ],
    ["a free name", { free: true }, true, "Sending directly starts once the clip is saved."],
    [
      "a free name whose clip will burn",
      { free: true, burnAfterRead: true },
      false,
      "Sending directly starts once the clip is saved.",
    ],
    [
      "a clip that burns after reading",
      { burnAfterRead: true },
      false,
      "Sending directly waits for live sync to connect.",
    ],
    [
      "a site with no live sync",
      { status: "unavailable" },
      false,
      "Sending directly waits for live sync to connect.",
    ],
    [
      "a page that can't write",
      { readOnly: true },
      false,
      "Sending directly waits for live sync to connect.",
    ],
  ])("shows sending directly on %s, or says why it waits", (_, extra, shown, why) => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const { result } = renderHook(() => useDirectTransfers(handle(extra).value));
    expect(result.current.shown).toBe(shown);
    const { blocked } = result.current;
    expect(blocked && say(blocked, "en")).toBe(why);
  });

  it("says why it waits in a browser without WebRTC", () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    const { result } = renderHook(() => useDirectTransfers(handle({}).value));
    const { blocked } = result.current;
    expect(blocked && say(blocked, "en")).toBe(
      "This browser can't connect straight to another device (WebRTC).",
    );
  });

  it("says a browser without WebRTC can't, where the clip would offer it", () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    const { result } = renderHook(() => useDirectTransfers(handle({}).value));
    expect([result.current.offered, result.current.noWebRtc]).toEqual([false, true]);
  });

  it("attaches the files that fit, and asks where to send directly each larger one", async () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    await siteLimits.load();
    const { value, sent } = handle({});
    const { result } = renderHook(() => useDirectTransfers(value));
    const small = sized("small.txt", 1);
    const largest = sized("largest.bin", TEST_SITE_LIMITS.maxFileBytes);
    const large = sized("large.bin", TEST_SITE_LIMITS.maxFileBytes + 1);
    const uploaded: File[][] = [];
    act(() => result.current.attach([small, largest], (files) => uploaded.push(files)));
    expect(result.current.picking).toBeNull();
    act(() => result.current.attach([small, large], (files) => uploaded.push(files)));
    expect(uploaded).toEqual([[small, largest], [small]]);
    expect(result.current.picking).toEqual({ files: [large], tooLarge: true });
    act(() => result.current.picked("them"));
    expect(sent).toEqual([["them", "large.bin"]]);
    expect(result.current.picking).toBeNull();
    act(() => result.current.pick([small], false));
    act(() => result.current.picked(null));
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["live sync isn't connected", { status: "offline" }, "while live sync isn't connected"],
    ["the clip burns after reading", { burnAfterRead: true }, "burns after reading doesn't offer"],
    ["a page that can't write", { readOnly: true }, null],
    ["the site runs no live sync", { status: "unavailable" }, null],
  ])("attaches every file where %s, saying why it can't go directly", async (_, extra, why) => {
    vi.stubGlobal("RTCPeerConnection", class {});
    await siteLimits.load();
    const { result } = renderHook(() => useDirectTransfers(handle(extra).value));
    const large = sized("large.bin", TEST_SITE_LIMITS.maxFileBytes + 1);
    const uploaded: [File[], string | null][] = [];
    act(() =>
      result.current.attach([large], (files, tooBigWhy) =>
        uploaded.push([files, tooBigWhy && say(tooBigWhy, "en")]),
      ),
    );
    expect(result.current.picking).toBeNull();
    expect(uploaded).toEqual([[[large], why === null ? null : expect.stringContaining(why)]]);
  });

  it("says a browser without WebRTC can't send a file too large directly", async () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    await siteLimits.load();
    const { result } = renderHook(() => useDirectTransfers(handle({}).value));
    const whys: (string | null)[] = [];
    act(() =>
      result.current.attach([sized("a.txt", 1)], (_, why) => whys.push(why && say(why, "en"))),
    );
    expect(whys).toEqual([
      "Nor can it be sent directly: this browser can't connect straight to another device.",
    ]);
  });

  it("keeps the screen on while a file moves, and only then", async () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const request = vi.fn(async () => ({ release: async () => {} }) as WakeLockSentinel);
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    const going = (phase: "moving" | "waiting"): TransferEntry => ({
      id: "t",
      role: "sending",
      peer: "them",
      peerName: null,
      file: { name: "a", size: 4, type: "" },
      state:
        phase === "moving"
          ? { phase, bytes: 1, total: 4, held: false, reconnecting: false }
          : { phase },
    });
    const { rerender } = renderHook(
      ({ entries }) => useDirectTransfers(handle({ entries }).value),
      {
        initialProps: { entries: [going("waiting")] },
      },
    );
    expect(request).not.toHaveBeenCalled();
    rerender({ entries: [going("waiting"), going("moving")] });
    expect(request).toHaveBeenCalledWith("screen");
  });

  it("says two devices connect only on one network where the site sets no STUN server", () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const sameNetwork = () =>
      renderHook(() => useDirectTransfers(handle({}).value)).result.current.sameNetworkOnly;
    expect(sameNetwork()).toBe(true);
    setClientConfig({ basePath: "", stunUrls: "stun:stun.example:3478" });
    onTestFinished(() => setClientConfig({ basePath: "" }));
    expect(sameNetwork()).toBe(false);
  });

  it("gives no reason where it offers to send directly", async () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    await siteLimits.load();
    const { result } = renderHook(() => useDirectTransfers(handle({}).value));
    const whys: unknown[] = [];
    act(() => result.current.attach([sized("a.txt", 1)], (_, why) => whys.push(why)));
    expect(whys).toEqual([null]);
  });
});

describe("TransferCard", () => {
  const entry = (state: TransferEntry["state"]): TransferEntry => ({
    id: "t-1",
    role: "receiving",
    peer: "them",
    peerName: "Safari · iPhone",
    file: { name: "film.mp4", size: 1, type: "" },
    state,
  });

  /** The card as a page shows it, its transfers as `entries` and `history` say. */
  function Card({
    entries,
    history = [],
    setOpen,
  }: {
    entries: TransferEntry[];
    history?: HistoryItem[];
    setOpen: (open: boolean) => void;
  }) {
    const { value } = handle({ entries, history });
    const direct = useDirectTransfers(value);
    return (
      <TransferCard
        direct={direct}
        channel={value.channel}
        url="u"
        panel={{ dialog: { setOpen } }}
      />
    );
  }

  function card(entries: TransferEntry[], history: HistoryItem[] = []) {
    vi.stubGlobal("RTCPeerConnection", class {});
    const setOpen = vi.fn();
    // Mounted with nothing first, as a page is before a transfer arrives.
    const view = render(<Card entries={[]} setOpen={setOpen} />);
    view.rerender(<Card entries={entries} history={history} setOpen={setOpen} />);
    return { setOpen };
  }

  it("shows a prompt over the picker, closing the panel's sheet as it opens, and says an invite came", () => {
    const { setOpen } = card([entry({ phase: "waiting" })]);
    expect(screen.getByRole("dialog").textContent).toContain("Take this file directly?");
    expect(screen.getByRole("dialog").textContent).toContain("From Safari · iPhone");
    expect(setOpen).toHaveBeenCalledWith(false);
    expect(announcedLines("polite")).toContain("Take this file directly? film.mp4");
  });

  it("says no invite came for a prompt that compares the code", () => {
    card([
      entry({
        phase: "comparing",
        code: "1",
        options: null,
        confirmed: false,
        peerConfirmed: false,
      }),
    ]);
    expect(screen.getByRole("dialog").textContent).toContain("Compare");
    expect(announcedLines("polite")).toEqual([]);
  });

  it("shows the picker while no transfer asks anything, with the other devices alone", () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const { value } = handle({});
    const setOpen = vi.fn();
    function Picking() {
      const direct = useDirectTransfers(value);
      return (
        <>
          <button type="button" onClick={() => direct.pick([sized("a.txt", 1)], false)}>
            pick
          </button>
          <TransferCard
            direct={direct}
            channel={value.channel}
            url="u"
            panel={{ dialog: { setOpen } }}
          />
        </>
      );
    }
    render(<Picking />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => screen.getByRole("button", { name: "pick" }).click());
    // Only a prompt closes the panel's sheet.
    expect(setOpen).not.toHaveBeenCalled();
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "them browser" })).toHaveProperty("checked", true);
  });

  it.each([
    ["sending", "done", "film.mp4: Sent"],
    ["sending", "failed", "film.mp4: Not sent"],
    ["receiving", "done", "film.mp4: Saved"],
    ["receiving", "failed", "film.mp4: Not saved"],
  ] as const)("says a %s transfer that ended %s to a screen reader", (role, outcome, said) => {
    // Ended after the card opened.
    const at = Date.now() + 60_000;
    const older = (id: string) => ({ ...past(id, "x"), name: "old.txt", at });
    card([], [older("o-1"), older("o-2"), { ...past("t", "x"), role, outcome, at }]);
    expect(announcedLines("assertive")).toContain(said);
    expect(announcedLines("assertive").join()).not.toContain("old.txt");
  });

  it("says nothing of a transfer that ended before the page opened", () => {
    card([], [{ ...past("t", "x"), at: Date.now() - 1 }]);
    expect(announcedLines("assertive").join()).not.toContain("film.mp4");
  });

  it("answers a prompt for its transfer, naming a device by the name it had on the clip", async () => {
    vi.stubGlobal("RTCPeerConnection", class {});
    const { value, transfers } = handle({
      entries: [{ ...entry({ phase: "waiting" }), id: "t-9", peerName: null }],
    });
    function Prompted() {
      const direct = useDirectTransfers(value);
      return (
        <TransferCard
          direct={direct}
          channel={value.channel}
          url="u"
          panel={{ dialog: { setOpen: vi.fn() } }}
        />
      );
    }
    render(<Prompted />);
    expect(screen.getByRole("dialog").textContent).toContain("From them browser");
    await userEvent.click(screen.getByRole("button", { name: "Take it" }));
    expect(transfers.act.mock.calls).toEqual([["t-9", { do: "accept" }]]);
  });
});

const past = (id: string, peer: string): HistoryItem => ({
  id,
  role: "sending",
  name: "film.mp4",
  size: 1,
  peer,
  at: 0,
  outcome: "done",
});

describe("DirectFiles", () => {
  const moving = (id: string, peer: string): TransferEntry => ({
    id,
    role: "sending",
    peer,
    peerName: null,
    file: { name: `${id}.bin`, size: 4, type: "" },
    state: { phase: "moving", bytes: 1, total: 4, held: false, reconnecting: false },
  });

  /** The files card's column of the transfers `extra` gives, with the handle's tab transfers. */
  function files(extra: Parameters<typeof handle>[0], alone = false) {
    vi.stubGlobal("RTCPeerConnection", class {});
    const { value, transfers } = handle(extra);
    const shown = { column: false };
    function Files() {
      const direct = useDirectTransfers(value);
      shown.column = showsDirectFiles(direct);
      return shown.column ? <DirectFiles direct={direct} alone={alone} /> : null;
    }
    render(<Files />);
    return { shown, transfers };
  }

  it("lists no transfer going while only the history shows", () => {
    const { shown } = files({ history: [past("t-0", "them")], readOnly: true });
    expect(shown.column).toBe(true);
    expect(screen.queryByRole("list", { name: "Sent directly" })).toBeNull();
  });

  it("is nothing where sending directly isn't shown, no transfer shows and none ended", () => {
    const prompting = { ...moving("t-1", "them"), state: { phase: "waiting" as const } };
    const { shown } = files({ entries: [{ ...prompting, role: "receiving" }], readOnly: true });
    expect(shown.column).toBe(false);
  });

  // [case, handle, alone, what its note says]
  it.each([
    [
      "with another device",
      {},
      false,
      "Send a large file straight to another device open on this clip: no server in between, no size limit.",
    ],
    [
      "alone on the clip",
      {},
      true,
      "No other device has this clip open. Press Send directly for a code that opens it on the other device.",
    ],
    [
      "while live sync is down",
      { status: "offline" },
      false,
      "Sending directly waits for live sync to connect.",
    ],
  ])("says what sending directly does while it holds none, %s", (_, extra, alone, note) => {
    files(extra, alone);
    screen.getByText(note);
    const offered = !("status" in extra);
    expect(screen.getByRole("button", { name: "Send directly" })).toHaveProperty(
      "disabled",
      !offered,
    );
  });

  it("lists the transfers going, then those ended, once each, and acts on each", async () => {
    const { shown, transfers } = files({
      entries: [moving("t-1", "them"), moving("t-2", "gone"), moving("t-3", "nameless")],
      history: [
        { ...past("t-1", "them"), name: "still-shown.txt" },
        { ...past("t-0", "them"), name: "ended.txt" },
      ],
      devices: [device("me"), device("them"), { ...device("nameless"), device: "" }],
    });
    expect(shown.column).toBe(true);
    expect(screen.getAllByRole("listitem").at(-1)?.textContent).toContain("ended.txt");
    expect(document.body.textContent).not.toContain("still-shown.txt");
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    const rows = within(screen.getByRole("list", { name: "Sent directly" }));
    expect(rows.getAllByRole("listitem").map((li) => li.textContent?.split(" · ")[0])).toEqual([
      // The tile's extension first, hidden from screen readers.
      "BINt-1.binSending to them browser",
      "BINt-2.binSending to Unknown device",
      "BINt-3.binSending to Unknown device",
    ]);
    await userEvent.click(defined(rows.getAllByRole("button", { name: "Cancel" })[1]));
    expect(transfers.act.mock.calls).toEqual([["t-2", { do: "cancel" }]]);
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    expect(transfers.clearHistory).toHaveBeenCalledOnce();
  });
});
