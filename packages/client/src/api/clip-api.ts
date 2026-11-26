import { API_PATHS, CLIP_SUBROUTES, clipFileRoute } from "@copypaste/core/paths";
import { isRefusalCode, type RefusalCode } from "@copypaste/core/refusals";
import {
  CLIP_NAME_HEADER,
  ClipAppendResponse,
  clipEtag,
  ClipGetResponse,
  ClipOpenResponse,
  type ClipRef,
  ClipSaveResponse,
  ExpiryResponse,
  FileUrlResponse,
  HELD_CLIP_HEADER,
  type HeldClip,
  IDEMPOTENCY_KEY_HEADER,
  LIVE_SYNC_PATH,
  LiveSyncResponse,
  OkResponse,
  OWNER_TOKEN_HEADER,
  RealtimeGrant,
  type RealtimeGrantRequest,
  RemovedFileResponse,
  type RevealClipRequest,
  type SaveClipRequest,
  SITE_SETTINGS_PATH,
  SiteSettingsResponse,
  SITE_PASS_HEADER,
  SITE_UNLOCK_PATH,
  SiteUnlockResponse,
  StaleRefusal,
} from "@copypaste/protocol/api";
import * as v from "valibot";
import { ApiError } from "./api-error.ts";
import { apiSender, type Sent } from "./api-sender.ts";
import { naming, type Named, onClip } from "./clip-headers.ts";
import { keepaliveBudget } from "./keepalive-budget.ts";
import { passingSiteLock, type SitePass } from "./site-pass.ts";
import { uploadFile, type UploadFileOptions } from "./upload-file.ts";
import { fetchUpload, type Upload } from "./upload.ts";
import { parseRetryAfter } from "../http/http-retry.ts";
import type { IdempotencyKey } from "../outbox/outbox.ts";

/**
 * The owner tokens this device holds, one per clip: the only proof of ownership, which leaves the
 * device only as a request header. Each method may find storage unavailable: `get` and `claim`
 * then answer null, and `set` and `drop` do nothing.
 */
export type OwnerTokens = {
  /** The token held for `slug`; it proves nothing until the server answers `isOwner`. */
  get(slug: string): string | null;
  /**
   * The token a create of `slug` claims ownership with: the one held when well formed, else a new
   * one, stored before the create goes out so that a retry sends the same.
   */
  claim(slug: string): string | null;
  set(slug: string, token: string): void;
  /** Forgets `token` for `slug`, unless another one was stored since. */
  drop(slug: string, token: string): void;
};

/** What a clip API client is made on: where the API is, and the device's own parts. */
export type ClipApiDeps = {
  /** The absolute or page-relative URL of the API's `path` (`/api/…`), base path included. */
  url: (path: string) => string;
  ownerTokens: OwnerTokens;
  /** Puts a file's bytes to storage; `fetchUpload` by default, which reports no progress. */
  upload?: Upload;
  /** Told each answer's `Date` header with the round trip it came in, in epoch ms. */
  onAnswer?: (date: string | null, sentAt: number, receivedAt: number) => void;
  /**
   * Told the code of each refusal a call ends with, before it throws it: not a `siteLocked` the
   * site's lock sends the call again past (`sitePass`).
   */
  onRefused?: (code: RefusalCode) => void;
  /** Told each answer this client can't make out (`ApiError.outOfStep`), before it throws. */
  onOutOfStep?: () => void;
  /** A locked site's pass, for a client that isn't a browser; a page's browser sends a cookie. */
  sitePass?: SitePass;
};

/** The answer's body checked against `schema`; a refusal throws as an ApiError. */
function answer<S extends v.GenericSchema>(
  res: Response,
  body: { code?: unknown },
  schema: S,
): v.InferOutput<S> {
  if (!res.ok) {
    const code = isRefusalCode(body.code) ? body.code : null;
    const stale = code === "stale" ? v.safeParse(StaleRefusal, body) : null;
    throw new ApiError(res.status, "refused", {
      retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
      code,
      codeGiven: typeof body.code === "string",
      catchUp: stale?.success ? stale.output.catchUp : null,
    });
  }
  const parsed = v.safeParse(schema, body);
  // A client older or newer than the server it talks to, e.g. across a deployment.
  if (!parsed.success) throw new ApiError(res.status, "unreadable");
  return parsed.output;
}

/** `init` carrying a locked site's `pass`, when there is one. */
function withPass(init: RequestInit, pass: string | null): RequestInit {
  if (pass === null) return init;
  const headers = new Headers(init.headers);
  headers.set(SITE_PASS_HEADER, pass);
  return { ...init, headers };
}

/**
 * A clip API client on `deps`. Sends the device's owner token for the clip; failures throw
 * ApiError. A change to a clip that exists names it (`ClipRef`), as the caller was shown it.
 */
export function createClipApi({
  url,
  ownerTokens,
  upload = fetchUpload,
  onAnswer,
  onRefused,
  onOutOfStep,
  sitePass,
}: ClipApiDeps) {
  const keepalives = keepaliveBudget();

  /**
   * `answer`, telling `onRefused` of a refusal's code and `onOutOfStep` of an answer this client
   * can't make out. Every call's answer goes through it.
   */
  function checked<S extends v.GenericSchema>(
    res: Response,
    body: { code?: unknown },
    schema: S,
  ): v.InferOutput<S> {
    if (!res.ok && isRefusalCode(body.code)) onRefused?.(body.code);
    try {
      return answer(res, body, schema);
    } catch (err) {
      if (err instanceof ApiError && err.outOfStep) onOutOfStep?.();
      throw err;
    }
  }

  /** `sendWithOwnerToken`'s answer, checked against `schema`. */
  async function clipCall<S extends v.GenericSchema>(
    slug: string,
    path: string,
    schema: S,
    init: RequestInit = {},
  ): Promise<v.InferOutput<S>> {
    const { res, body } = await sendWithOwnerToken(slug, path, init);
    return checked(res, body, schema);
  }

  /**
   * The answer of the clip API about `slug` at `path`, unchecked: `slug` named in its header, never
   * the path, the device's owner token for it sent along, never cached, through the site's lock
   * (`sendThroughSiteLock`).
   */
  function sendWithOwnerToken(slug: string, path: string, init: RequestInit) {
    const headers = new Headers(init.headers);
    headers.set(CLIP_NAME_HEADER, encodeURIComponent(slug));
    const token = ownerTokens.get(slug);
    if (token) headers.set(OWNER_TOKEN_HEADER, token);
    return sendThroughSiteLock(`${API_PATHS.clip}${path}`, { ...init, headers, cache: "no-store" });
  }

  /**
   * Sends one call as `init` gives it, adding no site pass and no owner token: every call ends
   * here, the unlock straight, as it can't wait on the lock it opens.
   */
  const sendAsGiven = apiSender(url, onAnswer);

  /** Trades the site's password for a pass: null when the site has none. */
  async function unlock(password: string): Promise<string | null> {
    const { res, body } = await sendAsGiven(SITE_UNLOCK_PATH, {
      method: "POST",
      body: JSON.stringify({ password }),
      cache: "no-store",
    });
    const answered = checked(res, body, SiteUnlockResponse);
    return answered.locked ? answered.pass : null;
  }

  const throughSiteLock = sitePass ? passingSiteLock(sitePass, unlock) : null;

  /**
   * The answer of the API at `apiPath` and its JSON body (empty when it has none), unchecked:
   * through the site's lock when this client holds a pass (`sitePass`); throws when none came.
   */
  function sendThroughSiteLock(apiPath: string, init: RequestInit): Promise<Sent> {
    if (!throughSiteLock) return sendAsGiven(apiPath, init);
    return throughSiteLock((pass) => sendAsGiven(apiPath, withPass(init, pass)));
  }

  /** A save's PUT, kept alive past the page when asked and small enough for browsers to. */
  function putSave<S extends v.GenericSchema>(
    slug: string,
    body: SaveClipRequest,
    schema: S,
    { keepalive = false, idempotencyKey }: { keepalive?: boolean; idempotencyKey?: IdempotencyKey },
  ) {
    const json = JSON.stringify(body);
    const bytes = new TextEncoder().encode(json).length;
    const kept = keepalive && keepalives.take(bytes);
    const headers: HeadersInit =
      idempotencyKey === undefined ? {} : { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey };
    const sent = clipCall(slug, "", schema, {
      method: "PUT",
      body: json,
      keepalive: kept,
      headers,
    });
    if (!kept) return sent;
    return sent.finally(() => keepalives.release(bytes));
  }

  /**
   * A save that may create the clip claims it with an owner token stored first, dropped only when
   * the server says another device owns the clip.
   */
  async function claimingSave(
    slug: string,
    body: SaveClipRequest,
    options: { keepalive?: boolean; idempotencyKey?: IdempotencyKey },
  ): Promise<ClipSaveResponse> {
    const claimed = body.mustExist ? null : ownerTokens.claim(slug);
    const res = await putSave(slug, body, ClipSaveResponse, options);
    if (res.created) ownerTokens.set(slug, res.ownerToken);
    else if (claimed !== null && !res.clip.isOwner) ownerTokens.drop(slug, claimed);
    return res;
  }

  const api = {
    /**
     * What this site's clips may hold and how long they last. `fresh` asks past any cached
     * answer: after a refusal over a limit, which the operator may have changed.
     */
    async siteSettings({ fresh = false }: { fresh?: boolean } = {}): Promise<SiteSettingsResponse> {
      const { res, body } = await sendThroughSiteLock(SITE_SETTINGS_PATH, {
        cache: fresh ? "no-cache" : "default",
      });
      return checked(res, body, SiteSettingsResponse);
    },

    /**
     * How this site's live sync is reached, for a client that isn't its page (the CLI): null
     * when it sets up none a client can reach.
     */
    async liveSync(): Promise<LiveSyncResponse> {
      const { res, body } = await sendThroughSiteLock(LIVE_SYNC_PATH, { cache: "no-store" });
      return checked(res, body, LiveSyncResponse);
    },

    get: (slug: string) => clipCall(slug, "", ClipGetResponse),

    /** Like `get`, but null while the clip is still as this device holds it (a 304). */
    async getIfChanged(slug: string, held: HeldClip): Promise<ClipGetResponse | null> {
      const { res, body } = await sendWithOwnerToken(slug, "", {
        headers: { [HELD_CLIP_HEADER]: clipEtag(held) },
      });
      if (res.status === 304) return null;
      return checked(res, body, ClipGetResponse);
    },

    /**
     * Reveals a burn-after-read clip, deleting it unless the caller may read its text already or
     * burn-after-read was turned off meanwhile: the answer's `burned` says which happened. Only
     * under the key `request` names, the one the reader checked its passphrase against: refused as
     * "encryption", deleting nothing, once the clip is under another.
     */
    reveal: (clip: ClipRef, request: RevealClipRequest, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.reveal, ClipOpenResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify(request),
      }),

    /**
     * A save other than of the text (a setting, encryption, a clip made from the home page), sent
     * under the key its `sendUntilAnswered` minted. Claims the clip as `saveText` does.
     */
    save: (slug: string, body: SaveClipRequest, named: { idempotencyKey: IdempotencyKey }) =>
      claimingSave(slug, body, named),

    /**
     * A save of the text, which names no key: its `saveId`, versions or `createOnly` keep it from
     * landing twice. `keepalive` outlives the page; a body too big for it goes out as a normal
     * request. Only the text savers call it (ESLint `no-restricted-properties`).
     */
    saveText: (slug: string, body: SaveClipRequest, options: { keepalive?: boolean } = {}) =>
      claimingSave(slug, body, options),

    /** Appends a text save's `update` to a clip that exists, not creating it; text savers only. */
    append: (
      slug: string,
      body: SaveClipRequest & { update: string; mustExist: true },
      options: { keepalive?: boolean } = {},
    ) => putSave(slug, body, ClipAppendResponse, options),

    /** Adds time over the `expiryVersion` the change was chosen at (`ChangeExpiryRequest`). */
    extend: (clip: ClipRef, minutes: number, baseExpiryVersion: number, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.extend, ExpiryResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify({ minutes, baseExpiryVersion }),
      }),

    /** A short-lived token for the clip's private live-sync channel; see `RealtimeGrantRequest`. */
    realtimeGrant: (slug: string, body: RealtimeGrantRequest) =>
      clipCall(slug, CLIP_SUBROUTES.realtime, RealtimeGrant, {
        method: "POST",
        body: JSON.stringify(body),
      }),

    /**
     * Creator only: gives the clip `ttlMinutes` from now, or keeps it while in use (`null`); over
     * the `expiryVersion` the change was chosen at, like `extend`.
     */
    setLifetime: (
      clip: ClipRef,
      ttlMinutes: number | null,
      baseExpiryVersion: number,
      named: Named,
    ) =>
      clipCall(clip.slug, CLIP_SUBROUTES.extend, ExpiryResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify({ ttlMinutes, baseExpiryVersion }),
      }),

    remove: (clip: ClipRef, named: Named) =>
      clipCall(clip.slug, "", OkResponse, { method: "DELETE", headers: naming(clip, named) }),

    fileUrl: (slug: string, fileId: string) =>
      clipCall(slug, clipFileRoute(fileId), FileUrlResponse),

    removeFile: (clip: ClipRef, fileId: string) =>
      clipCall(clip.slug, clipFileRoute(fileId), RemovedFileResponse, {
        method: "DELETE",
        headers: onClip(clip),
      }),

    uploadFile: (
      clip: ClipRef,
      meta: { name: string; mime: string; salt: string | null },
      body: Blob,
      options: UploadFileOptions = {},
    ) => uploadFile({ clipCall, removeFile: api.removeFile, upload }, clip, meta, body, options),
  };
  return api;
}

/** A clip API client, as `createClipApi` makes one. */
export type ClipApi = ReturnType<typeof createClipApi>;
