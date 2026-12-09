import type { LinkKind } from "@copypaste/core/access";
import {
  API_PATHS,
  CLIP_SUBROUTES,
  clipFileRoute,
  clipLinkRoute,
  byLinkFileRoute,
} from "@copypaste/core/paths";
import { isRefusalCode } from "@copypaste/core/refusals";
import {
  type AddClipLinkRequest,
  AddClipLinkResponse,
  ClipEntriesResponse,
  ClipInboxResponse,
  DROP_ENTRIES_PARAMS,
  DropEntriesResponse,
  type SendEntryRequest,
  SendEntryResponse,
  type TakenEntries,
  CLIP_LINK_HEADER,
  clipLinkHeader,
  ClipLinksResponse,
  LinkedClipResponse,
  LinkRealtimeGrant,
  type AddKeySlotRequest,
  ClipKeyResponse,
  type RekeyClipRequest,
  CLIP_KEY_PROOF_HEADER,
  keyProofHeader,
  CLIP_NAME_HEADER,
  ClipAppendResponse,
  clipEtag,
  ClipGetResponse,
  ClipRevealResponse,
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
  SITE_UNLOCK_PATH,
  SiteUnlockResponse,
} from "@copypaste/protocol/api";
import type * as v from "valibot";
import { answer, ApiError } from "./api-error.ts";
import { apiSender, type Sent } from "./api-sender.ts";
import type { ClipApiDeps } from "./clip-api.types.ts";
import { naming, type Named, onClip } from "./clip-headers.ts";
import { keepaliveBudget } from "./keepalive-budget.ts";
import { passingSiteLock, withPass } from "./site-pass.ts";
import { type FileToRegister, uploadFile, type UploadFileOptions } from "./upload-file.ts";
import { fetchUpload } from "./upload.ts";
import type { IdempotencyKey } from "../outbox/outbox.ts";

/**
 * A clip API client on `deps`. Sends the device's owner token for the clip and the write proof of
 * the key it holds for it; failures throw ApiError. A change to a clip that exists names it
 * (`ClipRef`), as the caller was shown it.
 */
export function createClipApi({
  url,
  ownerTokens,
  keyProofs,
  upload = fetchUpload,
  onAnswer,
  onRefused,
  onOutOfStep,
  sitePass,
}: ClipApiDeps) {
  const keepalives = keepaliveBudget();

  /**
   * `answer`, telling `onRefused` of a refusal's code and `onOutOfStep` of a response this client
   * can't read. Every call's response goes through it.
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

  /** `sendAboutClip`'s response, checked against `schema`. */
  async function clipCall<S extends v.GenericSchema>(
    slug: string,
    path: string,
    schema: S,
    init: RequestInit = {},
  ): Promise<v.InferOutput<S>> {
    const { res, body } = await sendAboutClip(slug, path, init);
    return checked(res, body, schema);
  }

  /**
   * The response of the clip API about `slug` at `path`, unchecked: `slug` named in its header,
   * never the path, the device's owner token and key proof for it sent along, never cached,
   * through the site's lock (`sendThroughSiteLock`).
   */
  function sendAboutClip(slug: string, path: string, init: RequestInit) {
    const headers = new Headers(init.headers);
    headers.set(CLIP_NAME_HEADER, encodeURIComponent(slug));
    const token = ownerTokens.get(slug);
    if (token) headers.set(OWNER_TOKEN_HEADER, token);
    const proofs = keyProofs?.get(slug) ?? [];
    if (proofs.length > 0) headers.set(CLIP_KEY_PROOF_HEADER, keyProofHeader(proofs));
    return sendThroughSiteLock(`${API_PATHS.clip}${path}`, { ...init, headers, cache: "no-store" });
  }

  /**
   * The response of the API to a link's holder at `path`, checked against `schema`: the link named
   * in its header (`CLIP_LINK_HEADER`), never the clip's name, an owner token or a key's proof,
   * never cached, through the site's lock.
   */
  async function sharedCall<S extends v.GenericSchema>(
    link: HolderLink,
    path: string,
    schema: S,
    init: RequestInit = {},
  ): Promise<v.InferOutput<S>> {
    const headers = new Headers(init.headers);
    headers.set(CLIP_LINK_HEADER, clipLinkHeader(link.kind, link.token));
    const url = `${API_PATHS.clip}${path}`;
    const { res, body } = await sendThroughSiteLock(url, { ...init, headers, cache: "no-store" });
    return checked(res, body, schema);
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
   * The response of the API at `apiPath` and its JSON body (empty when it has none), unchecked:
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
     * response: after a refusal over a limit, which the operator may have changed.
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
      const { res, body } = await sendAboutClip(slug, "", {
        headers: { [HELD_CLIP_HEADER]: clipEtag(held) },
      });
      if (res.status === 304) return null;
      return checked(res, body, ClipGetResponse);
    },

    /**
     * Reveals a burn-after-read clip, deleting it unless the caller may read its text already or
     * burn-after-read was turned off meanwhile: the response's `burned` says which happened. Only
     * under the key `request` names, the one the reader checked its passphrase against: refused as
     * "encryption", deleting nothing, once the clip is under another.
     */
    reveal: (clip: ClipRef, request: RevealClipRequest, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.reveal, ClipRevealResponse, {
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
     * committing twice. `keepalive` outlives the page; a body too big for it goes out as a normal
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

    /**
     * Creator only: gives the clip a new key, or none, with its whole text sealed under it
     * (`RekeyClipRequest`), proving the key it is under now (`keyProofs`), which the clip keeps
     * until the response.
     */
    rekey: (clip: ClipRef, body: RekeyClipRequest, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.rekey, ClipKeyResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify(body),
      }),

    /** Creator only: adds a slot wrapping the clip's key, proving it (`AddKeySlotRequest`). */
    addKeySlot: (clip: ClipRef, body: AddKeySlotRequest, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.keySlots, ClipKeyResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify(body),
      }),

    /** The clip's links, to one that may read its files: their secrets as the clip keeps them. */
    links: (slug: string) => clipCall(slug, CLIP_SUBROUTES.links, ClipLinksResponse),

    /**
     * Creator only: gives the clip a read-only or write-only link, in place of one of its links
     * when `body` names one (`AddClipLinkRequest`), under the key its `sendUntilAnswered` minted,
     * which the route requires.
     */
    addLink: (clip: ClipRef, body: AddClipLinkRequest, named: Named) =>
      clipCall(clip.slug, CLIP_SUBROUTES.links, AddClipLinkResponse, {
        method: "POST",
        headers: naming(clip, named),
        body: JSON.stringify(body),
      }),

    /** Creator only: turns off the clip's link `linkId`; done when it is already off. */
    removeLink: (clip: ClipRef, linkId: string) =>
      clipCall(clip.slug, clipLinkRoute(linkId), ClipLinksResponse, {
        method: "DELETE",
        headers: onClip(clip),
      }),

    /**
     * The clip's unmerged entries, what opens them and the links it held as they were read
     * (`ClipEntriesResponse`), to one that may edit it.
     */
    entries: (slug: string) => clipCall(slug, CLIP_SUBROUTES.entries, ClipEntriesResponse),

    /**
     * Drops the entries `taken` names from the clip, unmerged; refused as "entriesChanged" once
     * another request took any of them, a copy of this one among them, so it names no key.
     */
    dropEntries: (clip: ClipRef, taken: TakenEntries) => {
      const query = new URLSearchParams({
        [DROP_ENTRIES_PARAMS.through]: String(taken.through),
        [DROP_ENTRIES_PARAMS.count]: String(taken.count),
      });
      return clipCall(clip.slug, `${CLIP_SUBROUTES.entries}?${query}`, DropEntriesResponse, {
        method: "DELETE",
        headers: onClip(clip),
      });
    },

    /** What a link's holder reaches the clip by, naming the link alone (`HolderLink`). */
    byLink: {
      /** How a write-only link's holder seals what it sends into the clip (`ClipInbox`). */
      inbox: (link: HolderLink) => sharedCall(link, CLIP_SUBROUTES.byLinkInbox, ClipInboxResponse),
      /**
       * Sends an entry into the clip by a write-only link (`SendEntryRequest`), under the key its
       * `sendUntilAnswered` minted, which the route requires.
       */
      sendEntry: (link: HolderLink, body: SendEntryRequest, { idempotencyKey }: Named) =>
        sharedCall(link, CLIP_SUBROUTES.byLinkEntries, SendEntryResponse, {
          method: "POST",
          headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
          body: JSON.stringify(body),
        }),
      /** The clip as a read-only link's holder reads it (`LinkedClip`). */
      get: (link: HolderLink) => sharedCall(link, CLIP_SUBROUTES.byLink, LinkedClipResponse),
      /** A token to watch the clip's channel and hear its events, unseen. */
      realtimeGrant: (link: HolderLink) =>
        sharedCall(link, CLIP_SUBROUTES.byLinkRealtime, LinkRealtimeGrant, { method: "POST" }),
      /** A download link for the clip's file `fileId`. */
      fileUrl: (link: HolderLink, fileId: string) =>
        sharedCall(link, byLinkFileRoute(fileId), FileUrlResponse),
    },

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
      meta: FileToRegister,
      body: Blob,
      options: UploadFileOptions = {},
    ) => uploadFile({ clipCall, removeFile: api.removeFile, upload }, clip, meta, body, options),
  };
  return api;
}

/** A read-only or write-only link as its holder names it: its kind and its token. */
export type HolderLink = { kind: LinkKind; token: string };

/** A clip API client, as `createClipApi` makes one. */
export type ClipApi = ReturnType<typeof createClipApi>;
