import { type ClipMeta, OWNER_TOKEN_HEADER } from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { MESSAGES, say } from "#/shared/i18n";
import { clipStorageKey, errorMessage, serverNow } from "#/shared/lib";
import { onServerMayBeNewer } from "./app-version";
import { api, siteLimits } from "./clip-api";

const meta: ClipMeta = {
  slug: "some-clip",
  encrypted: false,
  salt: null,
  keyKind: null,
  kdfIterations: null,
  burnAfterRead: false,
  version: 2,
  burnVersion: 0,
  expiryVersion: 0,
  keptDays: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  expiresAt: null,
  isOwner: true,
  files: [],
};
const payload = { ...meta, content: "", state: null, updates: [] };

describe("this browser's owner tokens", () => {
  const ownerKey = () => clipStorageKey("owner", "some-clip");
  let stored: Map<string, string>;

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    });
  });

  /** Answers every save with `answer`, recording the owner token each request carried. */
  function answerSaves(answer: () => Response) {
    const sent: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get(OWNER_TOKEN_HEADER));
        return answer();
      }),
    );
    return sent;
  }
  const updated = (isOwner: boolean) => () =>
    Response.json({ created: false, clip: { ...meta, isOwner } });

  it("stores a new token under the clip's hashed name before a create goes out", async () => {
    const sent = answerSaves(updated(true));
    await api.saveText("some-clip", { content: "hi" });
    expect(sent[0]).toMatch(/^[\w-]{32}$/);
    expect(stored.get(ownerKey())).toBe(sent[0]);
  });

  it("sends the stored token again when a create is retried after its answer was lost", async () => {
    let calls = 0;
    const sent = answerSaves(() => {
      if (++calls === 1) throw new TypeError("Failed to fetch");
      return updated(true)();
    });
    await expect(api.saveText("some-clip", { content: "hi" })).rejects.toMatchObject({ status: 0 });
    await api.saveText("some-clip", { content: "hi" });
    expect(sent[1]).toBe(sent[0]);
    expect(stored.get(ownerKey())).toBe(sent[0]);
  });

  it("forgets its token when another device created the clip first", async () => {
    answerSaves(updated(false));
    await api.saveText("some-clip", { content: "hi" });
    expect(stored.has(ownerKey())).toBe(false);
  });

  it("leaves a token another tab stored meanwhile", async () => {
    answerSaves(() => {
      stored.set(ownerKey(), "another-tabs-token");
      return updated(false)();
    });
    await api.saveText("some-clip", { content: "hi" });
    expect(stored.get(ownerKey())).toBe("another-tabs-token");
  });

  it("replaces a stored token of a form the server would refuse, so the create can go out", async () => {
    stored.set(ownerKey(), "not-a-token");
    const sent = answerSaves(updated(true));
    await api.saveText("some-clip", { content: "hi" });
    expect(sent[0]).toMatch(/^[\w-]{32}$/);
    expect(stored.get(ownerKey())).toBe(sent[0]);
  });
});

describe("an upload to storage", () => {
  const clip = { slug: "my-clip", createdAt: meta.createdAt };
  const file = {
    id: "f1",
    name: "a.txt",
    mime: "text/plain",
    size: 2,
    createdAt: "",
    expiresAt: "",
  };

  /** Fakes the API's registration and confirmation of the file. */
  function fakeApi(uploadHeaders: Record<string, string> = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (`${init?.method} ${url}` === "POST /api/clip/files") {
          return Response.json(
            { fileId: "f1", uploadUrl: "https://store.test/put", uploadHeaders },
            { status: 201 },
          );
        }
        return Response.json({ file, clip: { createdAt: meta.createdAt, version: 2 } });
      }),
    );
  }

  /**
   * Fakes the browser's XMLHttpRequest to storage: answers with `status`, fails as offline
   * (`"offline"`), or never answers until aborted (`"hang"`). Returns each upload's headers and
   * the progress it reported.
   */
  function fakeXhr(status: number | "offline" | "hang") {
    const sent: { headers: [string, string][]; progress: number[] }[] = [];
    class FakeXhr {
      headers: [string, string][] = [];
      upload: { onprogress: ((e: { loaded: number }) => void) | null } = { onprogress: null };
      status = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open() {}
      setRequestHeader(name: string, value: string) {
        this.headers.push([name, value]);
      }
      abort() {
        this.onabort?.();
      }
      send(body: Blob) {
        const progress: number[] = [];
        sent.push({ headers: this.headers, progress });
        if (status === "hang") return;
        if (status === "offline") return void setTimeout(() => this.onerror?.(), 0);
        this.upload.onprogress?.({ loaded: body.size });
        progress.push(body.size);
        this.status = status;
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    return sent;
  }

  const upload = (options: { signal?: AbortSignal; onProgress?: (n: number) => void } = {}) =>
    api.uploadFile(clip, { name: "a.txt", mime: "text/plain", salt: null }, new Blob(["hi"]), {
      ...options,
    });

  it("sets each header once, the store's over the file's type, and reports progress", async () => {
    fakeApi({ "content-type": "application/octet-stream", "x-ms-blob-type": "BlockBlob" });
    const sent = fakeXhr(200);
    const progress: number[] = [];
    await upload({ onProgress: (loaded) => progress.push(loaded) });
    expect(sent.map((s) => s.headers)).toEqual([
      [
        ["content-type", "application/octet-stream"],
        ["x-ms-blob-type", "BlockBlob"],
      ],
    ]);
    expect(progress).toEqual([2]);
  });

  it.each([
    [403, MESSAGES.en.api.uploadLinkExpired],
    [500, MESSAGES.en.api.storageRefused(500)],
    ["offline" as const, MESSAGES.en.api.offline],
  ])("words a failure of storage (%s) in the page's words", async (status, words) => {
    fakeApi();
    fakeXhr(status);
    const err = await upload().catch((e: unknown) => e);
    expect(say(errorMessage(err), "en")).toBe(words);
  });

  it("stops the upload and rejects with an AbortError when the user cancels", async () => {
    fakeApi();
    const sent = fakeXhr("hang");
    const controller = new AbortController();
    const uploading = upload({ signal: controller.signal });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    controller.abort();
    await expect(uploading).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.map(([url, init]) => `${init?.method} ${String(url)}`),
      ).toContain("DELETE /api/clip/files/f1"),
    );
  });
});

describe("the server's clock", () => {
  it("is learned from every API response's Date header", async () => {
    const serverTime = Date.now() + 3_600_000; // this device runs an hour slow
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ clip: payload }, { headers: { date: new Date(serverTime).toUTCString() } }),
      ),
    );
    await api.get("some-clip");
    expect(Math.abs(serverNow() - serverTime)).toBeLessThan(2_000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ clip: payload }, { headers: { date: new Date().toUTCString() } }),
      ),
    );
    await api.get("some-clip");
  });
});

describe("the API's address", () => {
  it("is under the path the host mounts the app at", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ clip: payload }),
    );
    vi.stubGlobal("fetch", fetchMock);
    setClientConfig({ basePath: "/paste" });
    await api.get("some-clip");
    expect(defined(fetchMock.mock.calls[0])[0]).toBe("/paste/api/clip");
  });
});

describe("the tab's limits, after a refusal over one", () => {
  it("are asked again, fresh, and only after such a refusal", async () => {
    const refusals = [
      Response.json({ error: "Too large", code: "tooLarge" }, { status: 413 }),
      Response.json({ error: "Not found", code: "notFound" }, { status: 404 }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => defined(refusals.shift())),
    );
    await expect(api.get("some-clip")).rejects.toMatchObject({ code: "tooLarge" });
    await expect(api.get("some-clip")).rejects.toMatchObject({ code: "notFound" });
    expect(vi.mocked(api.siteSettings).mock.calls).toEqual([[{ fresh: true }]]);
    await vi.waitFor(() => expect(siteLimits.get()).toEqual(TEST_SITE_LIMITS));
  });
});

describe("an answer the page can't make out", () => {
  /** Listeners these cases joined, each stopped after its case, failed or not. */
  const joined: (() => void)[] = [];
  afterEach(() => {
    for (const stop of joined.splice(0)) stop();
  });

  it.each([
    ["tells", Response.json({ code: "codeFromANewerServer" }, { status: 409 }), 1],
    ["doesn't tell", Response.json({ code: "stale" }, { status: 409 }), 0],
  ])("%s listeners the server may be newer", async (_, res, told) => {
    const listener = vi.fn();
    joined.push(onServerMayBeNewer(listener));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res),
    );
    await expect(api.get("some-clip")).rejects.toMatchObject({ status: 409 });
    expect(listener).toHaveBeenCalledTimes(told);
  });
});
