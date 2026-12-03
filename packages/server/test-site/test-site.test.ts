import { createClipApi } from "@copypaste/client/api";
import { sendUntilAnswered } from "@copypaste/client/outbox";
import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import { deviceApi, SITE_ORIGIN, setupTestSite } from "./test-site.ts";

const { site, failNext, onBroadcast, onNext, refusal, sent, stored } = setupTestSite();

/** The device under test. */
const device = () => deviceApi(SITE_ORIGIN);

const NEW_CLIP = { content: "hello", createOnly: true };

const create = (api = device()) =>
  sendUntilAnswered((idempotencyKey) => api.save("my-clip", NEW_CLIP, { idempotencyKey }));

/** A create sent once, as `fetch` returns it. */
const createOnce = () =>
  fetch(`${SITE_ORIGIN}/api/clip`, {
    method: "PUT",
    headers: { [CLIP_NAME_HEADER]: "my-clip" },
    body: JSON.stringify(NEW_CLIP),
  });

describe("setupTestSite", () => {
  it("answers through the real routes and database", async () => {
    const made = await create();
    expect(made).toMatchObject({ created: true, clip: { content: "hello", version: 1 } });
    expect(await stored("my-clip")).toMatchObject({ content: "hello", version: 1 });
    expect(await device().get("my-clip")).toMatchObject({ clip: { isOwner: false } });
    expect(sent()).toEqual(["PUT /api/clip", "GET /api/clip"]);
  });

  it("starts each test on an empty database, store and request list", async () => {
    expect(await stored("my-clip")).toBeNull();
    expect(site.stored.size).toBe(0);
    expect(sent()).toEqual([]);
  });

  it("carries out a request whose answer it loses, and answers it again by its key", async () => {
    const api = device();
    const { clip } = await create(api);
    failNext("DELETE", "/api/clip", "answerLost");
    const removed = sendUntilAnswered((idempotencyKey) => api.remove(clip, { idempotencyKey }));
    await expect(removed).resolves.toEqual({ ok: true });
    expect(await stored("my-clip")).toBeNull();
    expect(sent()).toEqual(["PUT /api/clip", ...Array(2).fill("DELETE /api/clip")]);
    expect(site.requests[1]?.fault).toBe("answerLost");
  });

  it("carries out a request whose answer it loses before the client hears of it", async () => {
    failNext("PUT", "/api/clip", "answerLost");
    await expect(createOnce()).rejects.toThrow("fetch failed");
    expect(await stored("my-clip")).toMatchObject({ content: "hello" });
  });

  it("never carries out a request sent offline", async () => {
    failNext("PUT", "/api/clip", "offline");
    await expect(createOnce()).rejects.toThrow("fetch failed");
    expect(await stored("my-clip")).toBeNull();
  });

  it("answers a staged response without reaching the routes", async () => {
    failNext("PUT", "/api/clip", () => Response.json({ error: "busy" }, { status: 503 }));
    expect((await createOnce()).status).toBe(503);
    expect(await stored("my-clip")).toBeNull();
  });

  it("stores an upload's bytes, and serves them at the link it hands out", async () => {
    const api = device();
    const { clip } = await create(api);
    const meta = { name: "a.txt", mime: "text/plain", keyId: null, wrappedKey: null };
    const { file } = await api.uploadFile(clip, meta, new Blob(["bytes"]));
    const { url } = await api.fileUrl("my-clip", file.id);
    expect(await (await fetch(url)).text()).toBe("bytes");
  });

  it("refuses an upload of another size than its link was issued for", async () => {
    const api = createClipApi({
      url: (path) => `${SITE_ORIGIN}${path}`,
      ownerTokens: { get: () => null, claim: () => null, set: () => {}, drop: () => {} },
      upload: async (url, _body, headers) => {
        const res = await fetch(url, { method: "PUT", headers, body: "longer than sent" });
        expect(res.status).toBe(403);
        throw new Error("refused");
      },
    });
    const { clip } = await create(api);
    const meta = { name: "a.txt", mime: "text/plain", keyId: null, wrappedKey: null };
    await expect(api.uploadFile(clip, meta, new Blob(["x"]))).rejects.toThrow("refused");
    expect(site.stored.size).toBe(0);
  });

  it("records only the device under test's requests, with their bodies", async () => {
    await create(deviceApi());
    await device().get("my-clip");
    expect(site.requests).toEqual([{ method: "GET", route: "/api/clip" }]);
    await expect(create()).rejects.toMatchObject({ code: "nameTaken" });
    expect(site.requests[1]?.body).toEqual(NEW_CLIP);
  });

  it("runs another device's change as the next request names it, then sends it on", async () => {
    onNext("PUT", "/api/clip", () => create(deviceApi()));
    await expect(create()).rejects.toMatchObject({ code: "nameTaken" });
    expect(sent()).toEqual(["PUT /api/clip"]);
  });

  it("stages each request once, in the order staged", async () => {
    const busy = () => Response.json({ error: "busy" }, { status: 503 });
    failNext("PUT", "/api/clip", busy);
    failNext("PUT", "/api/clip", "offline");
    expect((await createOnce()).status).toBe(503);
    await expect(createOnce()).rejects.toThrow("fetch failed");
    expect((await createOnce()).status).toBe(201);
  });

  it("answers a staged refusal as the routes answer one", async () => {
    failNext("PUT", "/api/clip", refusal("logFull"));
    await expect(create()).rejects.toMatchObject({ status: 409, code: "logFull" });
  });

  it("grants a clip's channel and announces each change on it, as it is broadcast", async () => {
    const api = device();
    const { clip } = await create(api);
    const grant = await api.realtimeGrant("my-clip", {});
    const heard: string[] = [];
    onBroadcast(({ topic, event }) => void heard.push(`${event} on ${topic}`));
    await sendUntilAnswered((idempotencyKey) => api.remove(clip, { idempotencyKey }));
    expect(heard).toEqual([`deleted on ${grant.eventsTopic}`]);
    expect(site.broadcasts.at(-1)).toMatchObject({ topic: grant.eventsTopic, event: "deleted" });
  });

  it("answers a request once what its route announces after answering was heard", async () => {
    const api = device();
    const { clip } = await create(api);
    const heard: string[] = [];
    onBroadcast(async ({ event }) => {
      await new Promise((resolve) => setImmediate(resolve));
      heard.push(event);
    });
    await sendUntilAnswered((idempotencyKey) => api.remove(clip, { idempotencyKey }));
    expect(heard).toEqual(["deleted"]);
  });

  it("grants no channel and announces nothing without live sync", async () => {
    site.liveSync = false;
    const api = device();
    await create(api);
    await expect(api.realtimeGrant("my-clip", {})).rejects.toMatchObject({
      code: "liveSyncUnavailable",
    });
    expect(site.broadcasts).toEqual([]);
  });

  it("gives each request a millisecond of its own, so a clip made again is told apart", async () => {
    const api = device();
    const { clip: first } = await create(api);
    await sendUntilAnswered((idempotencyKey) => api.remove(first, { idempotencyKey }));
    const { clip: again } = await create(api);
    expect(again.createdAt).not.toBe(first.createdAt);
  });

  it("refuses a request while Date is faked, which its database's clock would follow", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await expect(createOnce()).rejects.toThrow("fake timers, not Date");
  });

  it("has no other origin", async () => {
    await expect(fetch("https://elsewhere.test/")).rejects.toThrow("The test site has no");
  });
});
