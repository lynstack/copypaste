// @vitest-environment jsdom
import { DOWNLOAD_WORKER_FILE, DOWNLOADS_FOLDER } from "@copypaste/core/paths";
import { defined } from "@copypaste/vitest-config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOWNLOAD_MESSAGE, DOWNLOAD_WORKER_SOURCE } from "./download-worker";
import {
  DownloadStopped,
  NotSavedAsItArrives,
  saveAsItArrives,
  saveStream,
  savesAsItArrives,
  WORKER_PING_MS,
  WORKER_READY_MS,
} from "./stream-download";
import { setClientConfig } from "../config";

type Listener = (event: never) => void;
type Message = { type: string; [key: string]: unknown };

/** One end of a channel: what it posts reaches the other end's `onmessage`, in a microtask. */
class FakePort {
  other!: FakePort;
  onmessage: ((event: { data: Message }) => void) | null = null;
  closed = false;
  postMessage(data: Message) {
    queueMicrotask(() => !this.other.closed && this.other.onmessage?.({ data }));
  }
  close() {
    this.closed = true;
  }
}

class FakeChannel {
  port1 = new FakePort();
  port2 = new FakePort();
  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}

/** The worker's script, run in a scope of the test's: what it listens to, the test dispatches. */
function runWorker() {
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
  };
  new Function("self", DOWNLOAD_WORKER_SOURCE)(scope);
  const dispatch = (type: string, event: object) => defined(listeners.get(type))(event as never);
  /** The messages the page sent the worker itself, by type, in order. */
  const received: string[] = [];
  return {
    scope,
    received,
    /** The page's handle on it: a message is the worker's `message` event, in a microtask. */
    handle: {
      postMessage(data: Message, ports: FakePort[] = []) {
        received.push(data.type);
        queueMicrotask(() => dispatch("message", { data, ports }));
      },
    },
    /** The worker's response to a request for `url`; none when it leaves it to the network. */
    fetch(url: string): Response | undefined {
      const responses: Response[] = [];
      dispatch("fetch", { request: { url }, respondWith: (r: Response) => responses.push(r) });
      return responses[0];
    },
  };
}

type Worker = ReturnType<typeof runWorker>;

/** A browser whose service worker registrations resolve to `registration`. */
function withServiceWorker(registration: object | Error) {
  const register = vi.fn(async (_url: string, _options: { scope: string }) => {
    if (registration instanceof Error) throw registration;
    return registration;
  });
  vi.stubGlobal("navigator", { serviceWorker: { register } });
  return register;
}

const FILE_BYTES = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);

/** A stream of `FILE_BYTES` in parts of 300 bytes, `failing` after the first when asked. */
function fileStream({ failing = false } = {}) {
  let from = 0;
  const cancelled = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (failing && from > 0) throw new DOMException("Unreadable", "OperationError");
      controller.enqueue(FILE_BYTES.slice(from, from + 300));
      from += 300;
      if (from >= FILE_BYTES.length) controller.close();
    },
    cancel: cancelled,
  });
  return { stream, cancelled };
}

const frame = () => document.querySelector("iframe") ?? undefined;
/** Lets what is queued run: the channel's messages are microtasks. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The blobs saved at once, by the name each was saved under. */
const savedBlobs: { name: string; blob: Blob }[] = [];

beforeEach(() => {
  vi.stubGlobal("MessageChannel", FakeChannel);
  const urls = new Map<string, Blob>();
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    urls.set(`blob:${urls.size}`, blob as Blob);
    return `blob:${urls.size - 1}`;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    savedBlobs.push({ name: this.download, blob: defined(urls.get(this.href)) });
  });
});

afterEach(() => {
  savedBlobs.length = 0;
  document.body.replaceChildren();
});

describe("saveStream through the download worker", () => {
  let worker: Worker;
  beforeEach(() => {
    worker = runWorker();
    withServiceWorker({ active: worker.handle });
  });

  /** Starts saving `stream` as `name`, and waits for the frame the browser downloads it in. */
  async function started(stream: ReadableStream<Uint8Array>, name = "notes.txt") {
    const progress: number[] = [];
    const saving = saveStream({ name, size: FILE_BYTES.length, stream }, (n) => progress.push(n));
    await vi.waitFor(() => expect(frame()).toBeDefined());
    return { saving, progress, response: defined(worker.fetch(defined(frame()).src)) };
  }

  it("registers the worker below the base path, for the downloads' folder alone", async () => {
    setClientConfig({ basePath: "/paste" });
    const register = withServiceWorker({ active: worker.handle });
    const { saving, response } = await started(fileStream().stream);
    await response.arrayBuffer();
    await saving;
    expect(register).toHaveBeenCalledExactlyOnceWith(`/paste/${DOWNLOAD_WORKER_FILE}`, {
      scope: `/paste/${DOWNLOADS_FOLDER}`,
    });
  });

  it("hands the browser the file as the worker pulls it, as an attachment under its name", async () => {
    const { saving, progress, response } = await started(fileStream().stream, "tên (1)'*.txt");
    const url = new URL(defined(frame()).src);
    expect(url.pathname).toMatch(new RegExp(`^/${DOWNLOADS_FOLDER}[0-9a-f-]{36}$`));
    expect(defined(frame()).hidden).toBe(true);
    expect(Object.fromEntries(response.headers)).toEqual({
      "content-type": "application/octet-stream",
      "content-length": String(FILE_BYTES.length),
      "content-disposition": "attachment; filename*=UTF-8''t%C3%AAn%20%281%29%27%2a.txt",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    // Nothing is read ahead of the browser: the worker pulls a part, then the next.
    expect(progress).toEqual([]);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(FILE_BYTES);
    await saving;
    expect(progress).toEqual([300, 600, 900, 1000]);
    // Left in the page: removed before the browser made a download of it, it would cancel it.
    expect(frame()).toBeDefined();
    expect(savedBlobs).toEqual([]);
  });

  it("takes an offer once, and leaves every other request to the network", async () => {
    const { saving, response } = await started(fileStream().stream);
    const { src } = defined(frame());
    expect(worker.fetch(src)).toBeUndefined();
    expect(worker.fetch(`http://localhost/${DOWNLOADS_FOLDER}unknown`)).toBeUndefined();
    await response.arrayBuffer();
    await saving;
  });

  it("fails the browser's download, and says why, when the file can't be read to its end", async () => {
    const { saving, response } = await started(fileStream({ failing: true }).stream);
    const failed = expect(saving).rejects.toMatchObject({ name: "OperationError" });
    await expect(response.arrayBuffer()).rejects.toThrow("The file can't be read to its end");
    await failed;
    expect(savedBlobs).toEqual([]);
  });

  it("stops reading the file once the browser gives the download up", async () => {
    const { stream, cancelled } = fileStream();
    const { saving, response } = await started(stream);
    const reader = defined(response.body ?? undefined).getReader();
    expect(defined((await reader.read()).value)).toEqual(FILE_BYTES.slice(0, 300));
    await reader.cancel();
    await saving;
    expect(cancelled).toHaveBeenCalledOnce();
  });

  it("writes to the worker every while under a download, and no more once it is done", async () => {
    vi.useFakeTimers();
    const saving = saveStream({ name: "a", size: FILE_BYTES.length, stream: fileStream().stream });
    await vi.advanceTimersByTimeAsync(0);
    // Asked for, and its first part pulled: the browser reads no further for now.
    const response = defined(worker.fetch(defined(frame()).src));
    const pings = () => worker.received.filter((type) => type === DOWNLOAD_MESSAGE.ping).length;
    await vi.advanceTimersByTimeAsync(WORKER_PING_MS - 1);
    expect(pings()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(pings()).toBe(1);
    // Each answered by the worker holding the download, so it goes on however long it takes.
    await vi.advanceTimersByTimeAsync(9 * WORKER_PING_MS);
    expect(pings()).toBe(10);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(FILE_BYTES);
    await saving;
    await vi.advanceTimersByTimeAsync(3 * WORKER_PING_MS);
    expect(pings()).toBe(10);
  });

  it("fails a download whose worker the browser stopped, and stops reading the file", async () => {
    vi.useFakeTimers();
    const { stream, cancelled } = fileStream();
    const saving = saveStream({ name: "a", size: FILE_BYTES.length, stream });
    const failed = expect(saving).rejects.toBeInstanceOf(DownloadStopped);
    await vi.advanceTimersByTimeAsync(0);
    defined(worker.fetch(defined(frame()).src));
    // Started again, the worker holds no download: it leaves the pings unanswered.
    const restarted = runWorker();
    worker.handle.postMessage = restarted.handle.postMessage;
    await vi.advanceTimersByTimeAsync(2 * WORKER_PING_MS - 1);
    expect(cancelled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(cancelled).toHaveBeenCalledOnce();
    expect(savedBlobs).toEqual([]);
    await vi.advanceTimersByTimeAsync(3 * WORKER_PING_MS);
    expect(restarted.received).toEqual([DOWNLOAD_MESSAGE.ping]);
  });

  it("saves the file whole when the browser never asks the worker for it", async () => {
    vi.useFakeTimers();
    const progress: number[] = [];
    const file = { name: "notes.txt", size: FILE_BYTES.length, stream: fileStream().stream };
    const saving = saveStream(file, (loaded) => progress.push(loaded));
    await vi.advanceTimersByTimeAsync(0);
    expect(frame()).toBeDefined();
    await vi.advanceTimersByTimeAsync(WORKER_READY_MS - 1);
    expect(progress).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await saving;
    expect(savedBlobs.map(({ name }) => name)).toEqual(["notes.txt"]);
    expect(new Uint8Array(await defined(savedBlobs[0]).blob.arrayBuffer())).toEqual(FILE_BYTES);
    await vi.advanceTimersByTimeAsync(3 * WORKER_PING_MS);
    expect(worker.received).toEqual([DOWNLOAD_MESSAGE.offer]);
  });

  it('saves a file whose name is no text as "download"', async () => {
    const { saving, response } = await started(fileStream().stream, "half \ud800 pair");
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''download",
    );
    await response.arrayBuffer();
    await saving;
  });

  it("waits for a worker still installing to be active", async () => {
    const listeners: (() => void)[] = [];
    const installing = {
      ...worker.handle,
      state: "installing",
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    };
    withServiceWorker({ active: null, installing, waiting: null });
    const saving = saveStream({ name: "a", size: FILE_BYTES.length, stream: fileStream().stream });
    await settled();
    expect(frame()).toBeUndefined();
    installing.state = "activated";
    listeners.forEach((listener) => listener());
    await vi.waitFor(() => expect(frame()).toBeDefined());
    await defined(worker.fetch(defined(frame()).src)).arrayBuffer();
    await saving;
    expect(savedBlobs).toEqual([]);
  });
});

describe("saveStream without the download worker", () => {
  const save = async (progress: number[] = []) => {
    const file = { name: "notes.txt", size: FILE_BYTES.length, stream: fileStream().stream };
    await saveStream(file, (loaded) => progress.push(loaded));
  };
  const expectSavedWhole = async () => {
    expect(savedBlobs.map(({ name }) => name)).toEqual(["notes.txt"]);
    const { blob } = defined(savedBlobs[0]);
    expect(blob.type).toBe("application/octet-stream");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(FILE_BYTES);
    expect(frame()).toBeUndefined();
  };

  it("reads the file whole, then saves it at once, in a browser with no service workers", async () => {
    vi.stubGlobal("navigator", {});
    const progress: number[] = [];
    await save(progress);
    await expectSavedWhole();
    expect(progress).toEqual([300, 600, 900, 1000]);
  });

  it.each([
    ["the browser refuses the worker", new DOMException("Refused", "SecurityError")],
    ["the worker never installs", { active: null, installing: null, waiting: null }],
  ])("saves the file whole when %s", async (_, registration) => {
    withServiceWorker(registration);
    await save();
    await expectSavedWhole();
  });

  it("saves the file whole when the worker being installed is given up", async () => {
    const listeners: (() => void)[] = [];
    const installing = {
      state: "installing",
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    };
    withServiceWorker({ active: null, installing: null, waiting: installing });
    const saving = save();
    await settled();
    installing.state = "redundant";
    listeners.forEach((listener) => listener());
    await saving;
    await expectSavedWhole();
  });

  it("saves the file whole once the worker left an offer unanswered for long enough", async () => {
    vi.useFakeTimers();
    const posted = vi.fn();
    withServiceWorker({ active: { postMessage: posted } });
    const saving = save();
    await vi.advanceTimersByTimeAsync(WORKER_READY_MS - 1);
    expect(savedBlobs).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await saving;
    await expectSavedWhole();
    // Given up for good: it isn't written to any longer.
    await vi.advanceTimersByTimeAsync(3 * WORKER_PING_MS);
    expect(posted).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: DOWNLOAD_MESSAGE.offer, name: "notes.txt" }),
      [expect.any(FakePort)],
    );
  });
});

describe("saveAsItArrives", () => {
  it("saves through the download worker, as it arrives, and says the browser can", async () => {
    const worker = runWorker();
    withServiceWorker({ active: worker.handle });
    expect(await savesAsItArrives()).toBe(true);
    const progress: number[] = [];
    const file = { name: "big.bin", size: FILE_BYTES.length, stream: fileStream().stream };
    const saving = saveAsItArrives(file, (n) => progress.push(n));
    await vi.waitFor(() => expect(frame()).toBeDefined());
    const response = defined(worker.fetch(defined(frame()).src));
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(FILE_BYTES);
    await saving;
    expect(progress).toEqual([300, 600, 900, 1000]);
    expect(savedBlobs).toEqual([]);
  });

  it("refuses, saving nothing, in a browser with no service workers", async () => {
    vi.stubGlobal("navigator", {});
    expect(await savesAsItArrives()).toBe(false);
    const { stream } = fileStream();
    const progress: number[] = [];
    const file = { name: "big.bin", size: FILE_BYTES.length, stream };
    await expect(saveAsItArrives(file, (n) => progress.push(n))).rejects.toBeInstanceOf(
      NotSavedAsItArrives,
    );
    expect(progress).toEqual([]);
    expect(savedBlobs).toEqual([]);
  });

  it("refuses, saving nothing, once the worker left the file untaken", async () => {
    vi.useFakeTimers();
    withServiceWorker({ active: { postMessage: vi.fn() } });
    const { stream } = fileStream();
    const saving = saveAsItArrives({ name: "big.bin", size: FILE_BYTES.length, stream });
    const refused = expect(saving).rejects.toBeInstanceOf(NotSavedAsItArrives);
    await vi.advanceTimersByTimeAsync(WORKER_READY_MS);
    await refused;
    expect(savedBlobs).toEqual([]);
  });
});
