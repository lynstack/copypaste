// @vitest-environment jsdom
import { LiveSyncLimitError } from "@copypaste/client/realtime";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { clipKeys, sealBytes, sealFileMeta, sealText, linkKeys } from "#/entities/clip";
import { ApiError, OPAQUE_MIME, type ClipMessage, type LinkedClip } from "#/shared/api";
import type * as SharedApi from "#/shared/api";
import { encodeChangesSince, encodeState, rootOf, seedDoc, textOf } from "#/shared/crdt";
import { MESSAGES } from "#/shared/i18n";
import { fromBase64, toBase64 } from "#/shared/lib";
import { LiveSyncSetupError, NoLiveSyncError } from "#/shared/realtime";
import type * as SharedRealtime from "#/shared/realtime";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { ReaderView } from "./reader-view";
import { REJOIN_MAX_MS, REJOIN_MS } from "../model/session/use-recovery-while-not-live";

const SECRET = "AbC_-9xyzXYZ0123456789";
const WORDS = MESSAGES.en.links.view;
const CHECK_WORDS = MESSAGES.en.clip.status;

/** What the API answers each load with, in order; the last one again after them. */
const loads: (LinkedClip | Error | Promise<LinkedClip>)[] = [];
let loadsAsked = 0;
/** The watch's handlers, once it started; null when the site has no live sync. */
let watching: {
  onMessage: (message: ClipMessage) => void;
  onEventsJoined: () => void;
  onStatus: (status: SharedRealtime.WatchStatus) => void;
} | null = null;
/** What starting a watch fails with, while set. */
let watchFails: Error | null = null;
let watchesAsked = 0;
/** While set, a watch stays "connecting" until it settles. */
let watchHeld: Promise<void> | null = null;
let grantsAsked = 0;
let watchesClosed = 0;
/** The channels the server's clip is on: those of the last load it answered. */
let served = "0123456789abcdef";
/** The channels the next grant names in place of `served`: the clip moved before it. */
let grantedOver: string | null = null;

vi.mock("#/shared/api", async (importOriginal) => {
  const actual = await importOriginal<typeof SharedApi>();
  const answer = async () => {
    const next = loads[Math.min(loadsAsked++, loads.length - 1)];
    if (!next) throw new Error("No load given");
    if (next instanceof Error) throw next;
    const clip = await next;
    served = clip.channel;
    return { clip };
  };
  return {
    ...actual,
    api: {
      ...actual.api,
      byLink: {
        get: answer,
        realtimeGrant: async () => {
          grantsAsked++;
          return {};
        },
        fileUrl: async () => ({ url: "https://files.test/f" }),
      },
    },
  };
});
vi.mock("#/shared/realtime", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedRealtime>()),
  watchAsReader: async (
    options: NonNullable<typeof watching> & { grant: () => Promise<unknown> },
  ) => {
    watchesAsked++;
    if (watchFails) throw watchFails;
    // As the real watch does, before it joins: its grant asked, then "connecting" told.
    await options.grant();
    watching = options;
    options.onStatus("connecting");
    if (watchHeld) await watchHeld;
    options.onStatus("live");
    const close = () => void watchesClosed++;
    // Granted for the channels the server's clip is on as it grants: the last load's.
    const channel = grantedOver ?? served;
    grantedOver = null;
    const forClip = { createdAt: "2026-01-01T00:00:00.000Z", keyId: null, channel };
    return { forClip, close };
  },
}));

afterEach(() => {
  loads.length = 0;
  loadsAsked = 0;
  watching = null;
  watchFails = null;
  watchesAsked = 0;
  watchHeld = null;
  grantsAsked = 0;
  watchesClosed = 0;
  served = "0123456789abcdef";
  grantedOver = null;
});

/** A clip whose text is `text`, as the server stores it: its doc's state, seeded. */
function clipOf(
  text: string,
  overrides: Partial<LinkedClip> = {},
  seed = "stored",
): { clip: LinkedClip; doc: Y.Doc } {
  const doc = seedDoc(text, seed);
  const clip: LinkedClip = {
    content: text,
    state: toBase64(encodeState(doc)),
    updates: [],
    encrypted: false,
    keyId: null,
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    files: [],
    channel: "0123456789abcdef",
    readSlot: null,
    ...overrides,
  };
  return { clip, doc };
}

/** `doc` with `typed` added at its end, as the update a device sends for it. */
function typedOn(doc: Y.Doc, typed: string): string {
  const before = Y.encodeStateVector(doc);
  textOf(doc).insert(textOf(doc).length, typed);
  return toBase64(encodeChangesSince(doc, before));
}

const textbox = () => screen.findByRole("textbox", { name: "Clip text" });
const textboxNow = () => screen.getByRole("textbox", { name: "Clip text" });

/** Lets the work a message started settle, in act. */
const flushed = () => act(async () => new Promise((r) => setTimeout(r, 20)));

/** A save's snapshot of `doc` as a device sends it, unencrypted. */
const snapshotOf = (doc: Y.Doc) => toBase64(Y.encodeSnapshotV2(Y.snapshot(doc)));

describe("ReaderView", () => {
  it("shows the clip's text read-only, saying it is for viewing only", async () => {
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    expect(field.textContent).toBe("hello");
    expect(field.getAttribute("aria-readonly")).toBe("true");
    screen.getByText("View only");
    expect(screen.getByRole("status").textContent).toBe("Updates as it's typed");
  });

  it("changes the text as a device types, and loads again for a save that brings no update", async () => {
    const { clip, doc } = clipOf("hello");
    loads.push(clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    const update = typedOn(doc, " world");
    act(() => {
      watching?.onMessage({
        event: "update",
        payload: { update, root: Number(rootOf(doc)), encrypted: false },
      });
    });
    await waitFor(() => expect(field.textContent).toBe("hello world"));
    expect(loadsAsked).toBe(1);

    // A save of the whole text, which brings no update: the clip as saved loads again.
    textOf(doc).insert(textOf(doc).length, "!");
    loads.push({ ...clip, content: "hello world!", state: toBase64(encodeState(doc)), version: 2 });
    act(() => {
      watching?.onMessage({
        event: "saved",
        payload: { createdAt: clip.createdAt, encrypted: false, version: 2 },
      });
    });
    await waitFor(() => expect(field.textContent).toBe("hello world!"));
    expect(loadsAsked).toBe(2);
  });

  it("passes over an update typed on a text grown from another seed, loading nothing", async () => {
    const { clip, doc } = clipOf("hello");
    loads.push(clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    const other = seedDoc("other", "elsewhere");
    act(() => {
      watching?.onMessage({
        event: "update",
        payload: {
          update: toBase64(encodeState(other)),
          root: Number(rootOf(other)),
          encrypted: false,
        },
      });
    });
    await flushed();
    expect(loadsAsked).toBe(1);
    expect(field.textContent).toBe("hello");
    expect(rootOf(doc)).not.toBe(rootOf(other));
  });

  it("loads nothing for a save whose snapshot the text holds, and loads one it lacks", async () => {
    const { clip, doc } = clipOf("hello");
    loads.push(clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    const saved = (snapshot: string) => ({
      event: "saved" as const,
      payload: { createdAt: clip.createdAt, encrypted: false, version: 2, snapshot },
    });
    act(() => watching?.onMessage(saved(snapshotOf(doc))));
    await flushed();
    expect(loadsAsked).toBe(1);

    textOf(doc).insert(5, " there");
    loads.push({ ...clip, content: "hello there", state: toBase64(encodeState(doc)) });
    act(() => watching?.onMessage(saved(snapshotOf(doc))));
    await waitFor(() => expect(loadsAsked).toBe(2));
  });

  it.each([
    ["a snapshot that isn't base64", "%%%"],
    ["one that isn't a snapshot", "AQID"],
  ])(
    "loads again for a save with %s, as it can't tell what the text lacks",
    async (_, snapshot) => {
      const { clip } = clipOf("hello");
      loads.push(clip);
      render(<ReaderView secret={SECRET} encrypted={false} />);
      await textbox();
      act(() => {
        watching?.onMessage({
          event: "saved",
          payload: { createdAt: clip.createdAt, encrypted: false, version: 2, snapshot },
        });
      });
      await waitFor(() => expect(loadsAsked).toBe(2));
    },
  );

  it("loads again once the events channel joins again, for what it missed meanwhile", async () => {
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onEventsJoined());
    await waitFor(() => expect(loadsAsked).toBe(2));
  });

  it("shows only the newest of two loads, whichever answers last", async () => {
    const { clip } = clipOf("hello");
    let answerOld: (clip: LinkedClip) => void = () => {};
    // Each a text replaced since: a seed of its own.
    loads.push(
      clip,
      new Promise((resolve) => (answerOld = resolve)),
      clipOf("newest", {}, "newest").clip,
    );
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(textboxNow().textContent).toBe("newest"));
    await act(async () => answerOld(clipOf("older", {}, "older").clip));
    await flushed();
    expect(textboxNow().textContent).toBe("newest");
  });

  it("says it no longer follows live once a load fails, keeping the text", async () => {
    loads.push(clipOf("hello").clip, new ApiError(0, "offline"));
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(WORDS.notLive.offline));
    expect(field.textContent).toBe("hello");
  });

  it("asks a token to watch by the link, and passes over a device's caret", async () => {
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    expect(grantsAsked).toBe(1);
    act(() => {
      watching?.onMessage({
        event: "cursor",
        payload: { from: "d", cursor: null, root: 1, encrypted: false },
      });
    });
    expect(field.textContent).toBe("hello");
    expect(loadsAsked).toBe(1);
  });

  it("never watches again for a grant newer than the load, once a load catches up", async () => {
    const { clip } = clipOf("hello");
    const moved = { ...clip, version: 2, channel: "fedcba9876543210" };
    loads.push(clip, moved);
    // Granted for the channels the clip moved to after its first load: the next load names them.
    grantedOver = moved.channel;
    const closedBefore = watchesClosed;
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(loadsAsked).toBe(2));
    await flushed();
    expect([grantsAsked, watchesClosed - closedBefore]).toEqual([1, 0]);
  });

  it("watches the clip's channels again once a load names others, and only then", async () => {
    const { clip, doc } = clipOf("hello");
    // Loaded again on its channels as they were, then once a read link moved them.
    loads.push(clip, { ...clip, version: 2 }, { ...clip, version: 3, channel: "fedcba9876543210" });
    // Closes counted from here: an earlier test's view may close its watch as it unmounts.
    const closedBefore = watchesClosed;
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();
    const left = watching;
    act(() => left?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(loadsAsked).toBe(2));
    await flushed();
    expect([grantsAsked, watchesClosed - closedBefore]).toEqual([1, 0]);

    act(() => left?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect([grantsAsked, watchesClosed - closedBefore]).toEqual([2, 1]));
    expect(watching).not.toBe(left);
    // What the watch left still says is passed over; the new one's is heard.
    const update = (text: string) => {
      textOf(doc).insert(textOf(doc).length, text);
      return toBase64(encodeState(doc));
    };
    const typed = (text: string) => ({
      event: "update" as const,
      payload: { update: update(text), root: Number(rootOf(doc)), encrypted: false },
    });
    act(() => left?.onMessage(typed(" left")));
    await flushed();
    expect(field.textContent).toBe("hello");
    act(() => watching?.onMessage(typed(" heard")));
    await waitFor(() => expect(field.textContent).toBe("hello left heard"));
  });

  it("reads an encrypted clip by its link's read slot: its text, what its devices type, its files", async () => {
    const clipKey = await clipKeys.newClipKey();
    const { publicKey: entryPublicKey } = await clipKeys.newEntryKey(clipKey);
    const { secret, link } = await linkKeys.newLink("read", { clipKey, entryPublicKey });
    const doc = seedDoc("hello", "stored");
    const toSeal = {
      text: "hello",
      state: encodeState(doc),
      snapshot: new Uint8Array(),
      createdAt: null,
    };
    const sealed = await sealText(clipKey, toSeal);
    const fileKey = await clipKeys.newFileKey(clipKey);
    const file = {
      id: "33333333-3333-4333-8333-333333333333",
      name: await sealFileMeta(fileKey.key, { name: "notes.txt", mime: "text/plain" }),
      mime: OPAQUE_MIME,
      size: 5,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wrappedKey: fileKey.wrapped,
    };
    const shared = {
      content: sealed.content,
      state: sealed.state ?? null,
      encrypted: true,
      keyId: clipKey.keyId,
      readSlot: link.readSlot,
      files: [file],
    };
    loads.push(clipOf("", shared).clip);
    render(<ReaderView secret={secret} encrypted />);
    const field = await textbox();
    await waitFor(() => expect(field.textContent).toBe("hello"));
    await screen.findByText("notes.txt");

    const update = await sealBytes(clipKey, "doc", fromBase64(typedOn(doc, " world")));
    act(() => {
      watching?.onMessage({
        event: "update",
        payload: { update, root: Number(rootOf(doc)), encrypted: true },
      });
    });
    await waitFor(() => expect(field.textContent).toBe("hello world"));

    // A save its typing brought: its sealed snapshot opens and the text holds it, so no load.
    const snapshotBytes = Uint8Array.from(Y.encodeSnapshotV2(Y.snapshot(doc)));
    const snapshot = await sealBytes(clipKey, "snapshot", snapshotBytes);
    act(() => {
      watching?.onMessage({
        event: "saved",
        payload: { createdAt: "2026-01-01T00:00:00.000Z", encrypted: true, version: 2, snapshot },
      });
    });
    await flushed();
    expect(loadsAsked).toBe(1);

    // A later load handing the clip over as unencrypted shows nothing of it: the text stays.
    loads.push(clipOf("forged").clip);
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(WORDS.notLive.offline));
    expect(loadsAsked).toBe(2);
    expect(field.textContent).toBe("hello world");
  });

  it("lists the clip's files to download", async () => {
    const file = {
      id: "33333333-3333-4333-8333-333333333333",
      name: "notes.txt",
      mime: "text/plain",
      size: 5,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wrappedKey: null,
    };
    loads.push(clipOf("hello", { files: [file] }).clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await screen.findByText("notes.txt");
    screen.getByRole("region", { name: "Files" });
  });

  it("says the link no longer works once a change shows it gone", async () => {
    loads.push(clipOf("hello").clip, new ApiError(404, "refused", { code: "linkGone" }));
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await screen.findByRole("heading", { name: "This link no longer works" });
  });

  it("says the link no longer works once its clip is deleted", async () => {
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "deleted", payload: {} }));
    await screen.findByRole("heading", { name: "This link no longer works" });
  });

  it.each([
    [
      "a link that no longer works",
      new ApiError(404, "refused", { code: "linkGone" }),
      "This link no longer works",
    ],
    [
      "an encrypted clip whose read slot its link doesn't open",
      clipOf("x", { encrypted: true, keyId: "keyidkeyidkeyid0", readSlot: `${"C".repeat(78)}==` })
        .clip,
      "Couldn't open this clip",
    ],
    [
      "an encrypted clip naming no read slot",
      clipOf("x", { encrypted: true, keyId: "keyidkeyidkeyid0" }).clip,
      "Couldn't open this clip",
    ],
  ])("shows no text for %s, saying why", async (_, answer, heading) => {
    loads.push(answer);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await screen.findByRole("heading", { name: heading });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  // A site handing over text as written in place of an encrypted clip's.
  it("shows nothing of an unencrypted clip by a link that says its clip is encrypted", async () => {
    loads.push(clipOf("forged").clip);
    render(<ReaderView secret={SECRET} encrypted />);
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("forged")).toBeNull();
  });

  it("offers to try again when the clip couldn't load, and shows it then", async () => {
    loads.push(new ApiError(0, "offline"), clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    act(() => retry.click());
    expect((await textbox()).textContent).toBe("hello");
  });
});

/** A server without live sync, as it refuses the watch's grant. */
const NO_LIVE_SYNC = new ApiError(503, "refused", { code: "liveSyncUnavailable" });
const status = () => screen.getByRole("status").textContent;
const checkButton = () => screen.findByRole("button", { name: "Check for changes" });
/** Presses Check for changes, and lets the load it starts end. */
const check = async () => {
  const button = await checkButton();
  await act(async () => button.click());
  await flushed();
};
/** `clip` as stored once a device added " again" to its text, in `doc`. */
function savedAgain(clip: LinkedClip, doc: Y.Doc): LinkedClip {
  textOf(doc).insert(textOf(doc).length, " again");
  const content = textOf(doc).toString();
  return { ...clip, content, state: toBase64(encodeState(doc)), version: 2 };
}
/** Tells the page its tab is looked at again. */
const lookAt = () => act(() => void window.dispatchEvent(new Event("focus")));
/** Lets `ms` pass on a clock that also moves on its own, so `waitFor` and `flushed` still end. */
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("ReaderView while it doesn't follow the clip live", () => {
  it.each([
    ["a server that grants none", NO_LIVE_SYNC],
    ["a host that runs without", new NoLiveSyncError("This host runs without live sync")],
  ])(
    "says a site has no live sync on %s, never watching again, and catches up when looked at",
    async (_, failure) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      watchFails = failure;
      const { clip, doc } = clipOf("hello");
      loads.push(clip, savedAgain(clip, doc));
      render(<ReaderView secret={SECRET} encrypted={false} />);
      const field = await textbox();
      await waitFor(() => expect(status()).toBe(WORDS.notLive.unavailable));
      screen.getByText(WORDS.about(false));
      expect(screen.queryByText(WORDS.about(true))).toBeNull();

      lookAt();
      await waitFor(() => expect(field.textContent).toBe("hello again"));
      await advance(REJOIN_MAX_MS);
      expect(watchesAsked).toBe(1);
      expect(status()).toBe(WORDS.notLive.unavailable);
    },
  );

  it("reports a host that set live sync up wrong, and says the site has none", async () => {
    const reports: ClientErrorReport[] = [];
    setClientErrorReporter((report) => reports.push(report));
    onTestFinished(() => setClientErrorReporter(null));
    watchFails = new LiveSyncSetupError("Missing the realtime server's URL");
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    await waitFor(() => expect(status()).toBe(WORDS.notLive.unavailable));
    expect(reports).toEqual([
      expect.objectContaining({ source: "live-sync", "error.type": "LiveSyncSetupError" }),
    ]);
  });

  it("loads the clip again on Check for changes, and says when it couldn't", async () => {
    watchFails = NO_LIVE_SYNC;
    const { clip, doc } = clipOf("hello");
    loads.push(clip, new ApiError(0, "offline"), savedAgain(clip, doc));
    render(<ReaderView secret={SECRET} encrypted={false} />);
    const field = await textbox();

    expect(screen.getByText(/^Loaded at /)).not.toBeNull();
    await check();
    expect((await screen.findByRole("alert")).textContent).toBe(CHECK_WORDS.checkFailedShort);
    expect(field.textContent).toBe("hello");
    // Still the site's setup, which a failed load says nothing new of.
    expect(status()).toBe(WORDS.notLive.unavailable);

    await check();
    await waitFor(() => expect(field.textContent).toBe("hello again"));
    expect(screen.queryByRole("alert")).toBeNull();
    // A reader can't tell the clip unchanged: no "Nothing new", the time of the load instead.
    screen.getByText(/^Loaded at /);
    expect(loadsAsked).toBe(3);
  });

  it("says the link no longer works once a check finds it gone", async () => {
    watchFails = NO_LIVE_SYNC;
    loads.push(clipOf("hello").clip, new ApiError(404, "refused", { code: "notFound" }));
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    await check();
    await screen.findByRole("heading", { name: "This link no longer works" });
  });

  it.each([
    ["addressFull", WORDS.notLive.addressFull],
    ["addressSpent", /^Live sync paused: your network has used .* by \d\d:00/],
    ["siteSpent", /^Live sync paused: this site has used .* by \d\d:00/],
  ] as const)(
    "says the realtime server's limit it met, %s, and offers a check",
    async (limit, said) => {
      watchFails = new LiveSyncLimitError(limit);
      loads.push(clipOf("hello").clip);
      render(<ReaderView secret={SECRET} encrypted={false} />);
      await textbox();
      await waitFor(() => expect(status()).toMatch(said));
      await checkButton();
      screen.getByRole("button", { name: CHECK_WORDS.liveSyncPaused });
      expect(screen.queryByRole("button", { name: CHECK_WORDS.liveSyncOff })).toBeNull();
    },
  );

  it("watches anew after a wait once a watch failed to start, then follows live", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    watchFails = new ApiError(0, "offline");
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    await waitFor(() => expect(status()).toBe(WORDS.notLive.offline));
    await checkButton();
    expect(watchesAsked).toBe(1);

    watchFails = null;
    await advance(REJOIN_MS); // the longest the first try to watch again waits
    await waitFor(() => expect(status()).toBe(WORDS.live));
    expect(watchesAsked).toBe(2);
    expect(screen.queryByRole("button", { name: "Check for changes" })).toBeNull();
  });

  it("watches anew and loads again as soon as the tab is looked at", async () => {
    watchFails = new ApiError(0, "offline");
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    await waitFor(() => expect(status()).toBe(WORDS.notLive.offline));

    watchFails = null;
    lookAt();
    await waitFor(() => expect(status()).toBe(WORDS.live));
    expect(watchesAsked).toBe(2);
    expect(loadsAsked).toBe(2);
  });

  it("watches anew after a load failed, loading again once its events join", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    loads.push(clipOf("hello").clip, new ApiError(0, "offline"), clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(status()).toBe(WORDS.notLive.offline));
    // From here: a test before this one may close its watch as it unmounts, after the reset.
    const closedBefore = watchesClosed;

    await advance(REJOIN_MS); // the longest the first try to watch again waits
    await waitFor(() => expect(watchesAsked).toBe(2));
    expect(watchesClosed - closedBefore).toBe(1);
    // Its watch hears again, but the text may still lack what the failed load would have brought.
    expect(status()).toBe(WORDS.notLive.offline);
    act(() => watching?.onEventsJoined());
    await waitFor(() => expect(status()).toBe(WORDS.live));
    expect(loadsAsked).toBe(3);
  });

  it("follows live again once a check loads the clip a load failed on, watching nothing anew", async () => {
    loads.push(clipOf("hello").clip, new ApiError(0, "offline"), clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    act(() => watching?.onMessage({ event: "changed", payload: {} }));
    await waitFor(() => expect(status()).toBe(WORDS.notLive.offline));

    await check();
    await waitFor(() => expect(status()).toBe(WORDS.live));
    expect(screen.queryByRole("button", { name: "Check for changes" })).toBeNull();
    expect(watchesAsked).toBe(1);
  });

  it("keeps saying it is off, and offering the check, while a watch started anew connects", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    watchFails = new ApiError(0, "offline");
    loads.push(clipOf("hello").clip);
    render(<ReaderView secret={SECRET} encrypted={false} />);
    await textbox();
    await waitFor(() => expect(status()).toBe(WORDS.notLive.offline));

    watchFails = null;
    let release = () => {};
    watchHeld = new Promise((resolve) => (release = resolve));
    await advance(REJOIN_MS); // the longest the first try to watch again waits
    await waitFor(() => expect(watchesAsked).toBe(2));
    await flushed();
    // Its join not yet answered: still off, the check still offered.
    expect(status()).toBe(WORDS.notLive.offline);
    await checkButton();

    await act(async () => release());
    await waitFor(() => expect(status()).toBe(WORDS.live));
  });
});
