import { DOWNLOAD_WORKER_FILE, DOWNLOADS_FOLDER } from "@copypaste/core/paths";
import { DOWNLOAD_MESSAGE as M } from "./download-worker";
import { clientConfig } from "../config";
import { registerServiceWorker } from "../lib";

/** A file to save: the name to save it under, and its bytes as they arrive, `size` in all. */
export type StreamedFile = { name: string; size: number; stream: ReadableStream<Uint8Array> };

/** How long the download worker has to take an offer before the file is saved without it. */
export const WORKER_READY_MS = 3_000;

/**
 * How often the page writes to the worker under a download: a browser stops a service worker no
 * event reached for 30 seconds, and the bytes come through a port, which is none. The worker
 * answers each while it holds the download.
 */
export const WORKER_PING_MS = 10_000;

/** How long a saved blob's object URL outlives its click, for the browser to start saving it. */
const BLOB_URL_MS = 10_000;

/** The MIME type of a file saved, which the browser never renders. */
const SAVED_MIME = "application/octet-stream";

/** `stream`, telling `onProgress` how many bytes passed so far, after each part. */
function counted(stream: ReadableStream<Uint8Array>, onProgress: (loaded: number) => void) {
  let loaded = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(part, controller) {
        loaded += part.length;
        onProgress(loaded);
        controller.enqueue(part);
      },
    }),
  );
}

/**
 * The download worker, registered on first use for `DOWNLOADS_FOLDER` alone; null where the
 * browser has no service workers or refuses this one (`registerServiceWorker`).
 */
function downloadWorker(): Promise<ServiceWorker | null> {
  const { basePath } = clientConfig();
  return registerServiceWorker(
    `${basePath}/${DOWNLOAD_WORKER_FILE}`,
    `${basePath}/${DOWNLOADS_FOLDER}`,
  );
}

/**
 * Sends the browser to `url` in a hidden frame of its own, so the page stays. The frame is left
 * in the page: a browser tells no one when a frame's navigation became a download, and removing
 * the frame before then, as right after a small file's last byte, cancels the download.
 */
function openInFrame(url: string) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = url;
  document.body.appendChild(frame);
}

/** The download worker stopped holding a download: the browser's copy of the file is cut short. */
export class DownloadStopped extends Error {
  override name = "DownloadStopped";
}

/**
 * Has the browser download `file` from `worker`, which pulls it from here chunk by chunk, so the
 * browser shows its progress and keeps none of it in memory. Resolves true once the last byte was
 * handed over, or the browser gave the download up; false, having read nothing of the stream, when
 * within `WORKER_READY_MS` the worker didn't take the offer, or the browser didn't ask it for the
 * file (a site the app is embedded in may refuse the frame). Rejects, having failed the browser's
 * download, with the stream's error, or with `DownloadStopped` once the worker left a ping
 * unanswered until the next: the browser stopped it, and the download with it.
 */
function saveThroughWorker(worker: ServiceWorker, file: StreamedFile): Promise<boolean> {
  const id = crypto.randomUUID();
  const { port1: port, port2: workersPort } = new MessageChannel();
  const { basePath } = clientConfig();
  return new Promise((resolve, reject) => {
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let pinging: ReturnType<typeof setInterval> | undefined;
    let answered = true;
    const finish = (settle: () => void) => {
      clearTimeout(waiting);
      clearInterval(pinging);
      port.close();
      settle();
    };
    const unused = () => finish(() => resolve(false));
    let waiting = setTimeout(unused, WORKER_READY_MS);
    const ping = () => {
      if (!answered) {
        void reader?.cancel();
        finish(() => reject(new DownloadStopped()));
        return;
      }
      answered = false;
      worker.postMessage({ type: M.ping, id });
    };
    const sendNext = async (from: ReadableStreamDefaultReader<Uint8Array>) => {
      try {
        const { done, value } = await from.read();
        if (done) {
          port.postMessage({ type: M.end });
          finish(() => resolve(true));
        } else {
          port.postMessage({ type: M.chunk, bytes: value }, [value.buffer]);
        }
      } catch (err) {
        port.postMessage({ type: M.fail });
        finish(() => reject(err));
      }
    };
    port.onmessage = ({ data }: MessageEvent<{ type: string }>) => {
      if (data.type === M.ready) {
        clearTimeout(waiting);
        waiting = setTimeout(unused, WORKER_READY_MS);
        pinging = setInterval(ping, WORKER_PING_MS);
        openInFrame(`${basePath}/${DOWNLOADS_FOLDER}${id}`);
      } else if (data.type === M.alive) {
        answered = true;
      } else if (data.type === M.pull) {
        clearTimeout(waiting);
        reader ??= file.stream.getReader();
        void sendNext(reader);
      } else if (data.type === M.cancel) {
        const stopped = () => finish(() => resolve(true));
        void (reader ?? file.stream).cancel().then(stopped, stopped);
      }
    };
    worker.postMessage({ type: M.offer, id, name: file.name, size: file.size }, [workersPort]);
  });
}

/** Has the browser save `blob` as `name`, at once: it holds the whole file already. */
function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), BLOB_URL_MS);
}

/**
 * The browser can't save a file as it arrives: it runs no download worker, or the worker didn't
 * take the file in time. Nothing of the file was saved.
 */
export class NotSavedAsItArrives extends Error {
  override name = "NotSavedAsItArrives";
}

/**
 * Whether this browser can save a file as it arrives, never holding it whole: whether the
 * download worker is active, which this registers. The worker may still leave a file untaken
 * (`saveAsItArrives`).
 */
export async function savesAsItArrives(): Promise<boolean> {
  return (await downloadWorker()) !== null;
}

/**
 * Has the browser save `file` through the download worker alone, as it arrives, telling
 * `onProgress` how many of its bytes were read so far: for a file too large to hold whole.
 * Resolves as `saveStream` does; rejects with `NotSavedAsItArrives`, having saved nothing, where
 * the worker can't take it, and otherwise as `saveStream` does.
 */
export async function saveAsItArrives(
  file: StreamedFile,
  onProgress: (loaded: number) => void = () => {},
): Promise<void> {
  const worker = await downloadWorker();
  const counting = { ...file, stream: counted(file.stream, onProgress) };
  if (!worker || !(await saveThroughWorker(worker, counting))) throw new NotSavedAsItArrives();
}

/**
 * Has the browser save `file`, telling `onProgress` how many of its bytes were read so far.
 * Through the download worker the file is among the browser's downloads from its first byte, and
 * is never held whole; where there is no worker, it is read whole first, then saved at once.
 * Resolves once every byte was handed over, or the person gave the download up in the browser;
 * rejects with the stream's error, or `DownloadStopped` when the browser stopped the worker under
 * the download, nothing kept of the file.
 */
export async function saveStream(
  file: StreamedFile,
  onProgress: (loaded: number) => void = () => {},
): Promise<void> {
  const counting = { ...file, stream: counted(file.stream, onProgress) };
  const worker = await downloadWorker();
  if (worker && (await saveThroughWorker(worker, counting))) return;
  // A generic type: the `download` attribute saves it, it is never rendered.
  const untyped = new Response(counting.stream, { headers: { "Content-Type": SAVED_MIME } });
  saveBlob(await untyped.blob(), file.name);
}
