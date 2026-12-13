import { OPAQUE_MIME } from "@copypaste/core/files";
import { DEFAULT_SITE_LIMITS } from "@copypaste/core/limits";
import {
  CLIP_CREATED_AT_HEADER,
  clipEtag,
  type ClipFile,
  type ClipMeta,
  HELD_CLIP_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  OWNER_TOKEN_HEADER,
  CLIP_KEY_PROOF_HEADER,
  CLIP_NAME_HEADER,
  CLIP_LINK_HEADER,
} from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api-error.ts";
import { API_TIMEOUT_MS } from "./api-sender.ts";
import { createClipApi } from "./clip-api.ts";
import type { OwnerTokens } from "./clip-api.types.ts";
import type { Upload } from "./upload.ts";
import { RESEND_BASE_MS, RESEND_MAX_MS, type IdempotencyKey } from "../outbox/outbox.ts";

const meta: ClipMeta = {
  slug: "some-clip",
  encrypted: false,
  keyId: null,
  pendingEntries: 0,
  keySlots: [],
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
  channel: "0123456789abcdef",
  links: [],
};
/** The whole clip as the server sends it: empty text, no state, no updates. */
const payload = { ...meta, content: "", state: null, updates: [] };
const file: ClipFile = {
  id: "f1",
  name: "a.txt",
  mime: "text/plain",
  size: 2,
  createdAt: "",
  expiresAt: "",
  wrappedKey: null,
};

/** A key as `sendUntilAnswered` mints one, for a test that calls a keyed write itself. */
const testIdempotencyKey = () => crypto.randomUUID() as IdempotencyKey;

/** The owner tokens the test's device holds, by clip name; a claim with none mints `NEW_TOKEN`. */
const held = new Map<string, string>();
const NEW_TOKEN = "n".repeat(32);
const ownerTokens: OwnerTokens = {
  get: (slug) => held.get(slug) ?? null,
  claim(slug) {
    if (!held.has(slug)) held.set(slug, NEW_TOKEN);
    return held.get(slug) ?? null;
  },
  set: (slug, token) => void held.set(slug, token),
  drop(slug, token) {
    if (held.get(slug) === token) held.delete(slug);
  },
};
/** What the test's storage does with an upload; each test that uploads sets it. */
let storage: Upload = () => Promise.reject(new Error("No storage in this test"));
/** Each response's `Date` header and round trip, as `onAnswer` was told them. */
const answers: [string | null, number, number][] = [];

const api = createClipApi({
  url: (path) => path,
  ownerTokens,
  upload: (...args) => storage(...args),
  onAnswer: (...answer) => void answers.push(answer),
});

beforeEach(() => {
  held.clear();
  answers.length = 0;
});

function captureFetch() {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ created: false, clip: meta }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () => defined(fetchMock.mock.calls[0])[1];
}

describe("ApiError", () => {
  it("tells a clip gone from a file of it gone", () => {
    const gone = (code: ConstructorParameters<typeof ApiError>[2]) =>
      new ApiError(404, "refused", code).clipGone;
    expect(gone({ code: "notFound" })).toBe(true);
    expect(gone({ code: "alreadyRevealed" })).toBe(true);
    expect(gone({ code: "fileNotFound" })).toBe(false);
    expect(new ApiError(409, "refused", { code: "stale" }).clipGone).toBe(false);
  });

  it.each([
    { case: "naming no code: no route answered it", error: new ApiError(404, "refused") },
    {
      case: "naming a code this client doesn't know",
      error: new ApiError(404, "refused", { codeGiven: true }),
    },
    { case: "from file storage", error: new ApiError(404, "storage") },
  ])("takes a 404 $case for no word on the clip", ({ error }) => {
    expect(error.clipGone).toBe(false);
  });

  it.each([
    [
      "a site with no room for a new clip",
      new ApiError(409, "refused", { code: "siteFull" }),
      true,
    ],
    ["another refusal", new ApiError(409, "refused", { code: "stale" }), false],
    ["a refusal naming no code", new ApiError(409, "refused"), false],
  ])("says whether the site is out of room for now, for %s", (_case, error, outOfRoom) => {
    expect(error.outOfRoom).toBe(outOfRoom);
  });

  it.each([
    ["a refusal that the clip moved on", new ApiError(409, "refused", { code: "stale" }), true],
    [
      "a conflict a load mends nothing of",
      new ApiError(409, "refused", { code: "logFull" }),
      false,
    ],
    ["a 409 the database named no code for", new ApiError(409, "refused"), true],
    [
      "a 409 naming a code this client doesn't know",
      new ApiError(409, "refused", { codeGiven: true }),
      false,
    ],
    ["a clip gone", new ApiError(404, "refused", { code: "notFound" }), false],
    ["no answer", new ApiError(0, "offline"), false],
    ["a server error", new ApiError(500, "refused"), false],
  ])("tells the clip moved on, to load again, from %s", (_, err, movedOn) => {
    expect(err.clipMovedOn).toBe(movedOn);
  });

  it("tells a request that may have committed from one the server refused", () => {
    const committed = (status: number) => new ApiError(status, "refused").mayHaveCommitted;
    for (const status of [0, 200, 408, 500, 504]) expect(committed(status)).toBe(true);
    for (const status of [400, 404, 409, 413, 429]) expect(committed(status)).toBe(false);
  });

  it.each([
    ["busy", new ApiError(503, "refused", { code: "busy" }), false],
    [
      "a refusal this client doesn't know",
      new ApiError(502, "refused", { codeGiven: true }),
      false,
    ],
    ["a timeout naming a refusal", new ApiError(408, "refused", { codeGiven: true }), false],
    ["a gateway error naming none", new ApiError(503, "refused"), true],
    ["an unreadable 2xx", new ApiError(200, "unreadable", { codeGiven: true }), true],
  ])("tells a server error's refusal, which committed nothing, by its code: %s", (_, err, may) => {
    expect(err.mayHaveCommitted).toBe(may);
  });

  const failWith = (
    status: number,
    headers: Record<string, string> = {},
    body: Record<string, string> = { error: "Nope" },
  ) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body, { status, headers })),
    );

  it("marks a rate limit as worth retrying, after the server's Retry-After", async () => {
    failWith(429, { "Retry-After": "7" });
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 429, transient: true, retryAfterMs: 7_000 });
  });

  it("marks a refusal as final", async () => {
    failWith(413);
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toMatchObject({
      status: 413,
      failure: "refused",
      transient: false,
      retryAfterMs: null,
      code: null,
    });
  });

  it("carries the server's code, which tells refusals with one status apart", async () => {
    failWith(409, {}, { error: "Changed", code: "stale" });
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: "stale" });
  });

  it.each([
    [{ error: "Not found" }, null, false],
    [{ error: "Gone", code: "someNewCode" }, null, true],
    [{ error: "Clip not found or expired", code: "notFound" }, "notFound", true],
  ])("tells whether the answer %j named a code at all", async (body, code, codeGiven) => {
    failWith(404, {}, body);
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 404, code, codeGiven });
  });

  it("refuses an answer that doesn't match the API's contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ clip: { ...meta, version: "2" } })),
    );
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 200, failure: "unreadable", transient: false });
  });

  it("marks a request that never reached the server as worth retrying", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const err = await api.get("some-clip").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 0, failure: "offline", transient: true });
  });
});

describe("a request the server doesn't answer", () => {
  /** A fetch that never responds on its own, and rejects as browsers do when its signal aborts. */
  function hangingFetch() {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("gives up after the timeout, as a failure worth retrying", async () => {
    vi.useFakeTimers();
    hangingFetch();
    const err = api.get("some-clip").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS);
    expect(await err).toMatchObject({ status: 408, failure: "timedOut", transient: true });
  });

  it("waits until the timeout before giving up", async () => {
    vi.useFakeTimers();
    hangingFetch();
    let settled = false;
    void api
      .get("some-clip")
      .finally(() => (settled = true))
      .catch(() => {});
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it("gives up on an answer whose body stops arriving", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
          },
        });
        return new Response(body, { status: 200 });
      }),
    );
    const err = api.get("some-clip").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS);
    expect(await err).toMatchObject({ status: 408, transient: true });
  });

  it("rejects with the caller's AbortError when the caller cancels, not as a network failure", async () => {
    hangingFetch();
    const controller = new AbortController();
    const uploading = api.uploadFile(
      { slug: "my-clip", createdAt: meta.createdAt },
      { name: "a.txt", mime: "text/plain", keyId: null, wrappedKey: null },
      new Blob(["hi"]),
      { signal: controller.signal },
    );
    controller.abort();
    await expect(uploading).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("api.saveText keepalive", () => {
  it("keeps a small save alive past the page", async () => {
    const init = captureFetch();
    await api.saveText("some-clip", { content: "hello" }, { keepalive: true });
    expect(init()?.keepalive).toBe(true);
  });

  it("measures the body in UTF-8 bytes, not characters", async () => {
    const init = captureFetch();
    // 30,000 characters, but 90,000 bytes in UTF-8: over the browsers' 64 KB keepalive cap.
    await api.saveText("some-clip", { content: "ệ".repeat(30_000) }, { keepalive: true });
    expect(init()?.keepalive).toBe(false);
  });

  it("never asks for keepalive unless the caller does", async () => {
    const init = captureFetch();
    await api.saveText("some-clip", { content: "hello" });
    expect(init()?.keepalive).toBe(false);
  });

  it("keeps the keepalive saves on their way under the browsers' cap together", async () => {
    let answer!: () => void;
    const fetchMock = vi.fn(
      (_url: string, _init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(Response.json({ created: false, clip: meta }));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const first = api.saveText("some-clip", { content: "a".repeat(40_000) }, { keepalive: true });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const firstAnswer = answer;
    const second = api.saveText("some-clip", { content: "b".repeat(30_000) }, { keepalive: true });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.map(([, init]) => init?.keepalive)).toEqual([true, false]);
    answer();
    firstAnswer();
    await Promise.all([first, second]);
    // Answered, the first frees its bytes for the next.
    vi.stubGlobal(
      "fetch",
      fetchMock.mockImplementation(async () => Response.json({ created: false, clip: meta })),
    );
    await api.saveText("some-clip", { content: "c".repeat(30_000) }, { keepalive: true });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.keepalive).toBe(true);
  });
});

describe("a stale refusal", () => {
  const refuse = (extra: object) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: "stale", code: "stale", ...extra }, { status: 409 }),
      ),
    );
  const catchUp = { version: 4, createdAt: meta.createdAt, snapshot: "c25h", updates: ["dXA="] };

  it("brings what the device lacks to catch up, when the server sends it", async () => {
    refuse({ catchUp });
    const err = await api.saveText("some-clip", { content: "x" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "stale", catchUp });
  });

  it("brings none it can't read", async () => {
    refuse({ catchUp: { version: "4" } });
    const err = await api.saveText("some-clip", { content: "x" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "stale", catchUp: null });
  });
});

describe("api.append", () => {
  const body = {
    update: "dXBk",
    expectKeyId: null,
    baseVersion: 1,
    baseCreatedAt: meta.createdAt,
    mustExist: true as const,
  };
  const answer = (extra: object) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ created: false, clip: meta, ...extra })),
    );

  it("brings what others saved since and the log's size", async () => {
    answer({ missed: ["b25l"], log: { updates: 2, bytes: 8 } });
    const res = await api.append("some-clip", body);
    expect(res).toMatchObject({ missed: ["b25l"], log: { updates: 2, bytes: 8 } });
  });

  it("can't read an answer without what was missed and the log", async () => {
    answer({ missed: [] });
    const err = await api.append("some-clip", body).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
  });

  it("keeps a small append alive past the page", async () => {
    const init = captureFetch();
    await api.append("some-clip", body, { keepalive: true }).catch(() => {});
    expect(init()?.keepalive).toBe(true);
    expect(JSON.parse(String(init()?.body))).toEqual(body);
  });
});

describe("naming the clip a change is asked for on", () => {
  /** The clip each request named; every call fails, as only the request is under test. */
  function namedClips() {
    const named: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        named.push(new Headers(init?.headers).get(CLIP_CREATED_AT_HEADER));
        return Response.json({ error: "Nope" }, { status: 400 });
      }),
    );
    return named;
  }

  it("names it on revealing, deleting, changing the expiry, and attaching or removing a file", async () => {
    const named = namedClips();
    const at = meta.createdAt;
    const clip = { slug: "some-clip", createdAt: at };
    const key = () => ({ idempotencyKey: testIdempotencyKey() });
    await Promise.allSettled([
      api.reveal(clip, { expectKeyId: null }, key()),
      api.remove(clip, key()),
      api.extend(clip, 15, 0, key()),
      api.setLifetime(clip, null, 0, key()),
      api.uploadFile(clip, { name: "a", mime: "", keyId: null, wrappedKey: null }, new Blob(["a"])),
      api.removeFile(clip, "f1"),
      api.rekey(clip, REKEY, key()),
      api.addKeySlot(clip, { expectKeyId: SAVE_CASE.keyId, slot: LINK_SLOT }, key()),
    ]);
    expect(named).toEqual([at, at, at, at, at, at, at, at]);
  });
});

/** A rekey turning the clip unencrypted, as small as one goes. */
const REKEY = {
  baseVersion: 3,
  expectKeyId: SAVE_CASE.keyId,
  expectSlotIds: [PASSPHRASE_SLOT.slotId],
  key: null,
  content: "plain",
  saveId: "33333333-3333-4333-8333-333333333333",
  links: [],
};

describe("api.rekey and api.addKeySlot", () => {
  it("post the change to the clip's key routes, under the key named, and read the clip back", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        sent.push([url, init?.method, headers.get(IDEMPOTENCY_KEY_HEADER), init?.body]);
        return Response.json({ clip: meta });
      }),
    );
    const clip = { slug: "some-clip", createdAt: meta.createdAt };
    const named = { idempotencyKey: testIdempotencyKey() };
    const addSlot = { expectKeyId: SAVE_CASE.keyId, slot: LINK_SLOT };
    expect(await api.rekey(clip, REKEY, named)).toEqual({ clip: meta });
    expect(await api.addKeySlot(clip, addSlot, named)).toEqual({ clip: meta });
    expect(sent).toEqual([
      ["/api/clip/key", "POST", named.idempotencyKey, JSON.stringify(REKEY)],
      ["/api/clip/key-slots", "POST", named.idempotencyKey, JSON.stringify(addSlot)],
    ]);
  });
});

describe("api.setLifetime", () => {
  it("sends the lifetime chosen, null included, over the expiry version", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push([url, init?.method, JSON.parse(String(init?.body))]);
        return Response.json({ error: "Nope" }, { status: 400 });
      }),
    );
    const clip = { slug: "some-clip", createdAt: meta.createdAt };
    const key = () => ({ idempotencyKey: testIdempotencyKey() });
    await api.setLifetime(clip, null, 3, key()).catch(() => {});
    await api.setLifetime(clip, 60, 4, key()).catch(() => {});
    expect(sent).toEqual([
      ["/api/clip/extend", "POST", { ttlMinutes: null, baseExpiryVersion: 3 }],
      ["/api/clip/extend", "POST", { ttlMinutes: 60, baseExpiryVersion: 4 }],
    ]);
  });
});

describe("api.reveal", () => {
  it("names the key the reader checked its passphrase against", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return Response.json({ error: "Nope" }, { status: 400 });
      }),
    );
    const clip = { slug: "some-clip", createdAt: meta.createdAt };
    const expectKeyId = "c2FsdHNhbHRzYWx0c2FsdA==";
    await api
      .reveal(clip, { expectKeyId }, { idempotencyKey: testIdempotencyKey() })
      .catch(() => {});
    expect(sent).toEqual([{ expectKeyId }]);
  });
});

describe("api.save and api.saveText owner tokens", () => {
  /** Responds to every save with `answer`, recording the owner token each request carried. */
  function answerSaves(answer: (token: string | null) => Response) {
    const sent: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const token = new Headers(init?.headers).get(OWNER_TOKEN_HEADER);
        sent.push(token);
        return answer(token);
      }),
    );
    return sent;
  }
  const created = (token: string | null) =>
    Response.json({ created: true, clip: payload, ownerToken: token }, { status: 201 });
  const updated = (isOwner: boolean) => () =>
    Response.json({ created: false, clip: { ...meta, isOwner } });

  it.each([
    ["a text save", () => api.saveText("some-clip", { content: "hi" })],
    [
      "a keyed save",
      () => api.save("some-clip", { content: "hi" }, { idempotencyKey: testIdempotencyKey() }),
    ],
  ])("claims a token before %s creates the clip, and sends it", async (_, save) => {
    const sent = answerSaves(created);
    await save();
    expect(sent).toEqual([NEW_TOKEN]);
    expect(held.get("some-clip")).toBe(NEW_TOKEN);
  });

  it("keeps the token the server answers a create with", async () => {
    answerSaves(() =>
      Response.json({ created: true, clip: payload, ownerToken: "s".repeat(32) }, { status: 201 }),
    );
    await api.saveText("some-clip", { content: "hi" });
    expect(held.get("some-clip")).toBe("s".repeat(32));
  });

  it("sends the same token when a create is retried after its answer was lost", async () => {
    let calls = 0;
    const sent = answerSaves(() => {
      calls++;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return updated(true)();
    });
    await expect(api.saveText("some-clip", { content: "hi" })).rejects.toMatchObject({ status: 0 });
    const res = await api.saveText("some-clip", { content: "hi" });
    expect(sent).toEqual([NEW_TOKEN, NEW_TOKEN]);
    expect(res.clip.isOwner).toBe(true);
    expect(held.get("some-clip")).toBe(NEW_TOKEN);
  });

  it("drops its token when another device created the clip first", async () => {
    answerSaves(updated(false));
    await api.saveText("some-clip", { content: "hi" });
    expect(held.has("some-clip")).toBe(false);
  });

  it("claims no token for a save to a clip that must already exist", async () => {
    const sent = answerSaves(updated(false));
    await api.saveText("some-clip", {
      content: "hi",
      mustExist: true,
      baseCreatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(sent).toEqual([null]);
    expect(held.has("some-clip")).toBe(false);
  });
});

describe("key proofs", () => {
  const PROOF = "p".repeat(43);

  /** Responds to every call with `answer`, recording the key proof each carried. */
  function recordProofs(answer: () => Response) {
    const sent: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get(CLIP_KEY_PROOF_HEADER));
        return answer();
      }),
    );
    return sent;
  }

  it("sends the proofs of the keys the device holds for the clip named, with every call on it", async () => {
    const ON_ITS_WAY = "q".repeat(43);
    const proofs: Record<string, string[]> = { keyed: [PROOF], changing: [PROOF, ON_ITS_WAY] };
    const proving = createClipApi({
      url: (path) => path,
      ownerTokens,
      keyProofs: { get: (slug) => proofs[slug] ?? [] },
    });
    const sent = recordProofs(() => Response.json({ clip: payload, burned: false }));
    await proving.get("keyed");
    await proving.get("plain");
    await proving.get("changing");
    const keyed = { slug: "keyed", createdAt: meta.createdAt };
    await proving.reveal(keyed, { expectKeyId: null }, { idempotencyKey: testIdempotencyKey() });
    expect(sent).toEqual([PROOF, null, `${PROOF}, ${ON_ITS_WAY}`, PROOF]);
  });

  it("sends none from a client holding no proofs", async () => {
    const sent = recordProofs(() => Response.json({ clip: payload }));
    await api.get("keyed");
    expect(sent).toEqual([null]);
  });
});

describe("api.getIfChanged", () => {
  const held = { createdAt: "2026-01-01T00:00:00.000Z", version: 3, isOwner: false };

  /** Answers every GET with `res`, recording the If-None-Match each was sent with. */
  function answerWith(res: () => Response) {
    const sent: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get(HELD_CLIP_HEADER));
        return res();
      }),
    );
    return sent;
  }

  it("names the clip it holds, and resolves null while the server says it is unchanged", async () => {
    const sent = answerWith(() => new Response(null, { status: 304 }));
    expect(await api.getIfChanged("my-clip", held)).toBeNull();
    expect(sent).toEqual([clipEtag(held)]);
  });

  it("resolves the clip once it changed", async () => {
    answerWith(() => Response.json({ clip: payload }));
    expect(await api.getIfChanged("my-clip", held)).toEqual({ clip: payload });
  });

  it("throws a refusal as any call does", async () => {
    answerWith(() =>
      Response.json({ error: "Clip not found or expired", code: "notFound" }, { status: 404 }),
    );
    await expect(api.getIfChanged("my-clip", held)).rejects.toMatchObject({ clipGone: true });
  });
});

describe("each refusal", () => {
  it("is told by its code before the call throws it, and an answer without one isn't", async () => {
    const told: string[] = [];
    const telling = createClipApi({
      url: (path) => path,
      ownerTokens,
      onRefused: (code) => void told.push(code),
    });
    const answers = [
      Response.json({ error: "Too large", code: "tooLarge" }, { status: 413 }),
      Response.json({ error: "Nope", code: "notACode" }, { status: 409 }),
      Response.json({ error: "Not found" }, { status: 404 }),
      Response.json({ clip: payload }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => defined(answers.shift())),
    );
    await expect(telling.get("a")).rejects.toMatchObject({ code: "tooLarge" });
    await expect(telling.get("a")).rejects.toMatchObject({ code: null, status: 409 });
    await expect(telling.get("a")).rejects.toMatchObject({ code: null, status: 404 });
    await telling.get("a");
    expect(told).toEqual(["tooLarge"]);
  });
});

describe("an answer this client can't make out", () => {
  const heldClip = { createdAt: "2026-01-01T00:00:00.000Z", version: 3, isOwner: false };

  it.each([
    [
      "a refusal code it doesn't know",
      () => Response.json({ code: "newCode" }, { status: 409 }),
      true,
    ],
    ["a body past the API's contract", () => Response.json({ clip: { slug: 1 } }), true],
    ["a refusal it knows", () => Response.json({ code: "stale" }, { status: 409 }), false],
    ["a refusal naming no code", () => Response.json({ error: "x" }, { status: 409 }), false],
  ])("is told for %s, on each way a call is answered", async (_, res, told) => {
    const onOutOfStep = vi.fn();
    const telling = createClipApi({ url: (path) => path, ownerTokens, onOutOfStep });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res()),
    );
    const calls: Record<string, () => Promise<unknown>> = {
      get: () => telling.get("a"),
      getIfChanged: () => telling.getIfChanged("a", heldClip),
      siteSettings: () => telling.siteSettings(),
    };
    for (const [name, call] of Object.entries(calls)) {
      onOutOfStep.mockClear();
      const outcome = await call().then(
        () => null,
        (err: unknown) => err,
      );
      expect([name, onOutOfStep.mock.calls.length]).toEqual([name, told ? 1 : 0]);
      expect([name, outcome instanceof ApiError && outcome.outOfStep]).toEqual([name, told]);
    }
  });

  it("isn't told for answers it reads, nor a clip unchanged", async () => {
    const onOutOfStep = vi.fn();
    const telling = createClipApi({ url: (path) => path, ownerTokens, onOutOfStep });
    const answers = [Response.json({ clip: payload }), new Response(null, { status: 304 })];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => defined(answers.shift())),
    );
    expect(await telling.get("a")).toEqual({ clip: payload });
    expect(await telling.getIfChanged("a", heldClip)).toBeNull();
    expect(onOutOfStep).not.toHaveBeenCalled();
  });
});

describe("api.liveSync", () => {
  it("asks the site's live-sync route past any cache, without an owner token", async () => {
    held.set("api", "o".repeat(32));
    const liveSync = { driver: "copypaste", url: "wss://rt.example" };
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ liveSync }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.liveSync()).toEqual({ liveSync });
    const [url, init] = defined(fetchMock.mock.calls[0]);
    expect([url, init?.cache, new Headers(init?.headers).get(OWNER_TOKEN_HEADER)]).toEqual([
      "/api/live-sync",
      "no-store",
      null,
    ]);
  });

  it.each([
    [
      "a site without the route",
      () => Response.json({ error: "Not found" }, { status: 404 }),
      { status: 404, failure: "refused" },
    ],
    [
      "an answer it can't read",
      () => Response.json({ liveSync: { driver: "pusher" } }),
      { status: 200, failure: "unreadable" },
    ],
  ])("throws for %s", async (_, answer, thrown) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer()),
    );
    await expect(api.liveSync()).rejects.toMatchObject(thrown);
  });

  it("times out after API_TIMEOUT_MS, as every call does", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_, reject) =>
            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted"))),
          ),
      ),
    );
    const asked = api.liveSync();
    const settled = vi.fn();
    asked.then(settled, settled);
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(asked).rejects.toMatchObject({ status: 408, failure: "timedOut" });
  });
});

describe("api.siteSettings", () => {
  /** Responds with `res`, recording each URL asked and how it let the cache respond. */
  function answerWith(res: () => Response) {
    const sent: [string, RequestCache | undefined, string | null][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push([url, init?.cache, new Headers(init?.headers).get(OWNER_TOKEN_HEADER)]);
        return res();
      }),
    );
    return sent;
  }

  it("asks the site's settings, letting the cache answer unless asked fresh", async () => {
    held.set("api", "o".repeat(32));
    const sent = answerWith(() => Response.json({ limits: DEFAULT_SITE_LIMITS }));
    expect(await api.siteSettings()).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(await api.siteSettings({ fresh: true })).toEqual({ limits: DEFAULT_SITE_LIMITS });
    expect(sent).toEqual([
      ["/api/settings", "default", null],
      ["/api/settings", "no-cache", null],
    ]);
  });

  it("throws limits it can't read as unreadable", async () => {
    answerWith(() => Response.json({ limits: { ...DEFAULT_SITE_LIMITS, maxFiles: -1 } }));
    await expect(api.siteSettings()).rejects.toMatchObject({ status: 200, failure: "unreadable" });
  });

  it("throws as offline when no answer came", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    await expect(api.siteSettings()).rejects.toMatchObject({ status: 0, failure: "offline" });
  });
});

describe("api.uploadFile", () => {
  const moved = { createdAt: "2026-01-01T00:00:00.000Z", version: 2 };
  const clip = { slug: "my-clip", createdAt: moved.createdAt };
  /** The clip each call of the last `fakeApi` named, by its `createdAt`. */
  const namedBy = new Map<string, string | null>();
  /** Fakes the API (registration, confirmation, removal) and records each call. */
  function fakeApi(confirmStatus = 200, uploadHeaders: Record<string, string> = {}) {
    const calls: string[] = [];
    namedBy.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const call = `${init?.method ?? "GET"} ${url}`;
        calls.push(call);
        namedBy.set(call, new Headers(init?.headers).get(CLIP_CREATED_AT_HEADER));
        if (call === "POST /api/clip/files") {
          return Response.json(
            { fileId: "f1", uploadUrl: "https://store.test/put", uploadHeaders },
            { status: 201 },
          );
        }
        if (call === "POST /api/clip/files/f1") {
          return Response.json({ file, clip: moved }, { status: confirmStatus });
        }
        return Response.json({ ok: true });
      }),
    );
    return calls;
  }

  /**
   * Fakes the direct upload to storage, refusing with `status` unless 200, or never answering
   * until aborted. Returns the headers each upload was sent with.
   */
  function fakeStorage(status: number | "hang") {
    const sentHeaders: Record<string, string>[] = [];
    storage = async (_url, _body, headers, { signal }) => {
      sentHeaders.push(headers);
      if (status === "hang") {
        return new Promise((_resolve, reject) => {
          if (signal?.aborted) reject(signal.reason);
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      }
      if (status !== 200) throw new ApiError(status, "storage");
    };
    return sentHeaders;
  }

  const upload = (signal?: AbortSignal) =>
    api.uploadFile(
      clip,
      { name: "a.txt", mime: "text/plain", keyId: null, wrappedKey: null },
      new Blob(["hi"]),
      {
        signal,
      },
    );

  it("sends a file with no type as opaque bytes", async () => {
    fakeApi();
    const sent = fakeStorage(200);
    await api.uploadFile(
      clip,
      { name: "a", mime: "", keyId: null, wrappedKey: null },
      new Blob(["hi"]),
    );
    expect(sent).toEqual([{ "content-type": OPAQUE_MIME }]);
  });

  it("registers nothing once cancelled before it starts", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return Response.json({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(upload(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      "POST /api/clip/files",
    ]);
  });

  it("registers, uploads and confirms the file", async () => {
    const calls = fakeApi();
    fakeStorage(200);
    expect(await upload()).toEqual({ file, clip: moved });
    expect(calls).not.toContain("DELETE /api/clip/files/f1");
  });

  it("sends the file's type and the store's headers, which may override it", async () => {
    fakeApi(200, { "content-type": "application/octet-stream", "x-ms-blob-type": "BlockBlob" });
    const sent = fakeStorage(200);
    await upload();
    expect(sent).toEqual([
      { "content-type": "application/octet-stream", "x-ms-blob-type": "BlockBlob" },
    ]);

    fakeApi();
    const plain = fakeStorage(200);
    await upload();
    expect(plain).toEqual([{ "content-type": "text/plain" }]);
  });

  it("withdraws the registration when storage refuses the upload", async () => {
    const calls = fakeApi();
    fakeStorage(403);
    await expect(upload()).rejects.toMatchObject({ status: 403, failure: "storage" });
    await vi.waitFor(() => expect(calls).toContain("DELETE /api/clip/files/f1"));
    expect(namedBy.get("DELETE /api/clip/files/f1")).toBe(clip.createdAt);
  });

  it("names the clip on registering and confirming the file", async () => {
    fakeApi();
    fakeStorage(200);
    await upload();
    expect(Object.fromEntries(namedBy)).toEqual({
      "POST /api/clip/files": clip.createdAt,
      "POST /api/clip/files/f1": clip.createdAt,
    });
  });

  it("withdraws the registration when the user cancels", async () => {
    const calls = fakeApi();
    fakeStorage("hang");
    const controller = new AbortController();
    const uploading = upload(controller.signal);
    await vi.waitFor(() => expect(calls).toContain("POST /api/clip/files"));
    controller.abort();
    await expect(uploading).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(calls).toContain("DELETE /api/clip/files/f1"));
  });

  it("sends the registration again under one key, and the confirmation, while their answers are lost", async () => {
    vi.useFakeTimers();
    const keys: (string | null)[] = [];
    const calls: string[] = [];
    let registrations = 0;
    let confirmations = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const call = `${init?.method ?? "GET"} ${url}`;
        calls.push(call);
        if (call === "POST /api/clip/files") {
          keys.push(new Headers(init?.headers).get(IDEMPOTENCY_KEY_HEADER));
          if (++registrations === 1) throw new TypeError("Failed to fetch");
          return Response.json(
            { fileId: "f1", uploadUrl: "https://store.test/put", uploadHeaders: {} },
            { status: 201 },
          );
        }
        if (++confirmations === 1) return Response.json({ error: "Down" }, { status: 503 });
        return Response.json({ file, clip: moved });
      }),
    );
    fakeStorage(200);
    const uploading = upload();
    await vi.advanceTimersByTimeAsync(10 * RESEND_BASE_MS);
    expect(await uploading).toEqual({ file, clip: moved });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    // A confirmation that succeeds when retried after a 503 isn't withdrawn.
    expect(calls).not.toContain("DELETE /api/clip/files/f1");
    vi.useRealTimers();
  });

  it("withdraws the registration again until answered, while offline", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    let withdrawals = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const call = `${init?.method ?? "GET"} ${url}`;
        calls.push(call);
        if (call === "POST /api/clip/files") {
          return Response.json(
            { fileId: "f1", uploadUrl: "https://store.test/put", uploadHeaders: {} },
            { status: 201 },
          );
        }
        if (call === "DELETE /api/clip/files/f1" && ++withdrawals === 1) {
          throw new TypeError("Failed to fetch");
        }
        return Response.json({ ok: true, clip: moved });
      }),
    );
    fakeStorage(403);
    await expect(upload()).rejects.toMatchObject({ status: 403 });
    await vi.advanceTimersByTimeAsync(RESEND_MAX_MS);
    expect(calls.filter((call) => call === "DELETE /api/clip/files/f1")).toHaveLength(2);
    vi.useRealTimers();
  });

  it("withdraws a confirmation out of resends, past what `resending` allows", async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    let withdrawals = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const call = `${init?.method ?? "GET"} ${url}`;
        calls.push(call);
        if (call === "POST /api/clip/files") {
          return Response.json(
            { fileId: "f1", uploadUrl: "https://store.test/put", uploadHeaders: {} },
            { status: 201 },
          );
        }
        if (call === "POST /api/clip/files/f1") {
          return Response.json({ error: "Down" }, { status: 503 });
        }
        if (++withdrawals === 1) throw new TypeError("Failed to fetch");
        return Response.json({ ok: true, clip: moved });
      }),
    );
    fakeStorage(200);
    const meta = { name: "a", mime: "", keyId: null, wrappedKey: null };
    const uploading = api.uploadFile(clip, meta, new Blob(["a"]), {
      // No longer than the first backoff's shortest wait: the confirmation goes once.
      resending: { forMs: RESEND_BASE_MS / 2 },
    });
    const refused = expect(uploading).rejects.toMatchObject({ status: 503 });
    await vi.advanceTimersByTimeAsync(RESEND_MAX_MS);
    await refused;
    await vi.advanceTimersByTimeAsync(RESEND_MAX_MS);
    expect(calls.filter((call) => call === "DELETE /api/clip/files/f1")).toHaveLength(2);
    vi.useRealTimers();
  });

  it("withdraws the registration when the confirmation fails", async () => {
    const calls = fakeApi(409);
    fakeStorage(200);
    await expect(upload()).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() => expect(calls).toContain("DELETE /api/clip/files/f1"));
  });
});

describe("each answer", () => {
  it("is told with its Date header and the round trip it came in", async () => {
    vi.useFakeTimers({ now: 1_000 });
    const date = new Date(5_000_000).toUTCString();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        vi.advanceTimersByTime(40);
        return Response.json({ clip: payload }, { headers: { date } });
      }),
    );
    await api.get("some-clip");
    expect(answers).toEqual([[date, 1_000, 1_040]]);
  });
});

describe("the API's address", () => {
  const hosted = () =>
    createClipApi({ url: (path) => `https://copy.example/paste${path}`, ownerTokens });

  it.each([
    ["a load", "GET", () => hosted().get("some clip")],
    [
      "a save",
      "PUT",
      () => hosted().save("some clip", { content: "hi" }, { idempotencyKey: testIdempotencyKey() }),
    ],
  ])(
    "sends %s to the clip's route the host gives, naming the clip in a header",
    async (_, method, call) => {
      const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
        Response.json({ clip: payload }),
      );
      vi.stubGlobal("fetch", fetchMock);
      await call().catch(() => {});
      const [url, init] = defined(fetchMock.mock.calls[0]);
      expect([init?.method ?? "GET", url, init?.cache]).toEqual([
        method,
        "https://copy.example/paste/api/clip",
        "no-store",
      ]);
      expect(new Headers(init?.headers).get(CLIP_NAME_HEADER)).toBe("some%20clip");
    },
  );
});

describe("the calls that read or grant", () => {
  const grant = {
    topic: "clip:t",
    eventsTopic: "clip-events:t",
    forClip: {
      createdAt: meta.createdAt,
      burnAfterRead: false,
      keyId: null,
      channel: meta.channel,
    },
    token: "jwt",
    expiresAt: 2,
    ownerKey: { kty: "EC", crv: "P-256", x: "x", y: "y" },
    ownerBadge: null,
    issuedAt: 1,
  };

  it.each([
    [
      "a live-sync grant",
      () => api.realtimeGrant("some-clip", { presenceKey: "6f0f3f0e-8f1a-4d3b-9b4a-1a2b3c4d5e6f" }),
      grant,
      ["POST", "/api/clip/realtime", '{"presenceKey":"6f0f3f0e-8f1a-4d3b-9b4a-1a2b3c4d5e6f"}'],
    ],
    [
      "a file's download link",
      () => api.fileUrl("some-clip", "f1"),
      { url: "https://store.test/get" },
      [undefined, "/api/clip/files/f1", undefined],
    ],
  ])("asks for %s and answers what the server sent", async (_, call, answer, sent) => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);
    expect(await call()).toEqual(answer);
    const [url, init] = defined(fetchMock.mock.calls[0]);
    expect([init?.method, url, init?.body]).toEqual(sent);
  });
});

describe("the links' calls", () => {
  const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";

  /** Every call sent: its URL, method, the headers that name a clip or a link, and its body. */
  function sentCalls(answer: unknown) {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        sent.push({
          url,
          method: init?.method ?? "GET",
          name: headers.get(CLIP_NAME_HEADER),
          link: headers.get(CLIP_LINK_HEADER),
          owner: headers.get(OWNER_TOKEN_HEADER),
          key: headers.get(IDEMPOTENCY_KEY_HEADER),
          createdAt: headers.get(CLIP_CREATED_AT_HEADER),
          body: init?.body ?? null,
        });
        return Response.json(answer);
      }),
    );
    return sent;
  }

  it("give, list and turn off a clip's links by its name", async () => {
    const link = { linkId: "77777777-7777-4777-8777-777777777777", kind: "read" as const };
    const links = [{ ...link, secret: "AbC_-9xyzXYZ0123456789", keyId: null }];
    const sent = sentCalls({ linkId: link.linkId, links });
    const clip = { slug: "some-clip", createdAt: meta.createdAt };
    const named = { idempotencyKey: testIdempotencyKey() };
    const body = {
      kind: "read" as const,
      token: TOKEN,
      secret: "AbC_-9xyzXYZ0123456789",
      readSlot: null,
      entryKeyMac: null,
      replaces: null,
      linkId: link.linkId,
    };
    expect(await api.addLink(clip, body, named)).toEqual({ linkId: link.linkId, links });
    expect(await api.links("some-clip")).toEqual({ links });
    expect(await api.removeLink(clip, link.linkId)).toEqual({ links });
    const common = { name: "some-clip", link: null };
    expect(sent).toEqual([
      expect.objectContaining({
        ...common,
        url: "/api/clip/links",
        method: "POST",
        key: named.idempotencyKey,
        body: JSON.stringify(body),
      }),
      expect.objectContaining({ ...common, url: "/api/clip/links", method: "GET" }),
      expect.objectContaining({
        ...common,
        url: `/api/clip/links/${link.linkId}`,
        method: "DELETE",
      }),
    ]);
  });

  it("read a clip by its link and grant it live sync, checking each answer", async () => {
    const link = { kind: "read" as const, token: TOKEN };
    const clip = {
      content: "hello",
      state: null,
      updates: [],
      encrypted: false,
      keyId: null,
      version: 1,
      createdAt: meta.createdAt,
      updatedAt: meta.createdAt,
      expiresAt: null,
      files: [],
      channel: meta.channel,
      readSlot: null,
    };
    const grant = {
      watchTopic: "clip-a",
      eventsTopic: "clip-events-a",
      forClip: { createdAt: meta.createdAt, keyId: null, channel: "0123456789abcdef" },
      token: "t",
      expiresAt: 1,
      issuedAt: 1,
    };
    const sent = sentCalls({ clip });
    expect(await api.byLink.get(link)).toEqual({ clip });
    sentCalls(grant);
    expect(await api.byLink.realtimeGrant(link)).toEqual(grant);
    expect(sent).toEqual([expect.objectContaining({ url: "/api/clip/by-link", method: "GET" })]);
    sentCalls({ clip: { ...clip, slug: 1 } });
    await expect(api.byLink.realtimeGrant(link)).rejects.toMatchObject({ failure: "unreadable" });
  });

  it("ask how to seal for a clip and send an entry by a write-only link alone, under a key", async () => {
    const link = { kind: "write" as const, token: TOKEN };
    const inbox = { keyId: null, entryPublicKey: null, entryKeyMac: null };
    const sent = sentCalls({ inbox });
    expect(await api.byLink.inbox(link)).toEqual({ inbox });
    sentCalls({ inbox: { ...inbox, slug: "name" } });
    expect(await api.byLink.inbox(link)).toEqual({ inbox });
    const named = { idempotencyKey: testIdempotencyKey() };
    const body = { keyId: null, entry: "sent in" };
    const sends = sentCalls({ sent: true });
    expect(await api.byLink.sendEntry(link, body, named)).toEqual({ sent: true });
    expect([...sent, ...sends]).toEqual([
      expect.objectContaining({ url: "/api/clip/by-link/inbox", method: "GET", key: null }),
      {
        url: "/api/clip/by-link/entries",
        method: "POST",
        name: null,
        link: `w1${TOKEN}`,
        owner: null,
        key: named.idempotencyKey,
        createdAt: null,
        body: JSON.stringify(body),
      },
    ]);
    sentCalls({ sent: false });
    await expect(api.byLink.sendEntry(link, body, named)).rejects.toMatchObject({
      failure: "unreadable",
    });
  });

  it("read a clip's entries and drop those named, by its name, naming the clip it dropped them of", async () => {
    const listed = {
      entryKey: null,
      entries: [{ seq: 4, keyId: null, entry: "one" }],
      links: [],
    };
    const sent = sentCalls(listed);
    expect(await api.entries("some-clip")).toEqual(listed);
    const drops = sentCalls({ pendingEntries: 0 });
    const clip = { slug: "some-clip", createdAt: meta.createdAt };
    expect(await api.dropEntries(clip, { through: 4, count: 1 })).toEqual({ pendingEntries: 0 });
    expect([...sent, ...drops]).toEqual([
      expect.objectContaining({ url: "/api/clip/entries", method: "GET", name: "some-clip" }),
      expect.objectContaining({
        url: "/api/clip/entries?through=4&count=1",
        method: "DELETE",
        name: "some-clip",
        key: null,
        createdAt: meta.createdAt,
      }),
    ]);
  });

  it("reach a clip by its link alone, never its name or an owner token", async () => {
    const sent = sentCalls({ url: "https://files.test/f1" });
    await api.byLink.fileUrl({ kind: "read", token: TOKEN }, "f1");
    expect(sent).toEqual([
      {
        url: "/api/clip/by-link/files/f1",
        method: "GET",
        name: null,
        link: `r1${TOKEN}`,
        owner: null,
        key: null,
        createdAt: null,
        body: null,
      },
    ]);
  });
});
