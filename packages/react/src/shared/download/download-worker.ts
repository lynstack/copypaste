/**
 * What a page and the download worker send each other, by `type`. To the worker itself: `offer`
 * (a download's `id`, `name` and `size`, with the port the rest goes through) and `ping` (a
 * download's `id`: a message keeps the browser from stopping an idle worker under a download).
 * Through the port, from the worker: `ready` (the offer is held), `alive` (in response to a
 * `ping`, while it holds the download), `pull` (send the next bytes) and `cancel` (the browser
 * gave the download up); from the page, each in response to a `pull`: `chunk` (`bytes`), `end`
 * (no bytes are left) and `fail` (the file can't be read to its end).
 */
export const DOWNLOAD_MESSAGE = {
  offer: "offer",
  ping: "ping",
  ready: "ready",
  alive: "alive",
  pull: "pull",
  cancel: "cancel",
  chunk: "chunk",
  end: "end",
  fail: "fail",
} as const;

const M = DOWNLOAD_MESSAGE;

/**
 * The download worker's script, which a host serves at `DOWNLOAD_WORKER_FILE`: a service worker
 * whose scope is `DOWNLOADS_FOLDER` alone, so it sees no request of the app's. A page offers it a
 * download; the browser, sent to the address ending in the offer's id, gets a response whose body
 * the worker pulls from the page chunk by chunk, saved under the offer's name as an attachment of
 * no type, never shown. An offer is taken once; any other request goes to the network. A worker
 * the browser stopped and started again holds no download: it leaves a `ping` unanswered.
 */
export const DOWNLOAD_WORKER_SOURCE = `"use strict";
const offers = new Map();
// The port of each download offered or being pulled, by its id.
const ports = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message) return;
  if (message.type === "${M.ping}") {
    const held = ports.get(message.id);
    if (held) held.postMessage({ type: "${M.alive}" });
  }
  if (message.type !== "${M.offer}") return;
  const port = event.ports[0];
  offers.set(message.id, { name: message.name, size: message.size });
  ports.set(message.id, port);
  port.postMessage({ type: "${M.ready}" });
});

function bodyFrom(id) {
  const port = ports.get(id);
  const done = () => {
    ports.delete(id);
    port.close();
  };
  let take = null;
  port.onmessage = (event) => take && take(event.data);
  return new ReadableStream({
    pull(controller) {
      return new Promise((resolve) => {
        take = (message) => {
          take = null;
          if (message.type === "${M.chunk}") controller.enqueue(message.bytes);
          else {
            if (message.type === "${M.end}") controller.close();
            else controller.error(new Error("The file can't be read to its end"));
            done();
          }
          resolve();
        };
        port.postMessage({ type: "${M.pull}" });
      });
    },
    cancel() {
      port.postMessage({ type: "${M.cancel}" });
      done();
    },
  });
}

// RFC 5987: what encodeURIComponent leaves that a header's value can't hold. A name that is no
// text (half a surrogate pair) has no encoding: the file is saved as "download".
function headerName(name) {
  try {
    return encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  } catch {
    return "download";
  }
}

self.addEventListener("fetch", (event) => {
  const id = new URL(event.request.url).pathname.split("/").pop();
  const offer = offers.get(id);
  if (!offer) return;
  offers.delete(id);
  event.respondWith(
    new Response(bodyFrom(id), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(offer.size),
        "Content-Disposition": "attachment; filename*=UTF-8''" + headerName(offer.name),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    }),
  );
});
`;
