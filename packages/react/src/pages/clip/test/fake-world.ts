import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import type * as v from "valibot";
import type {
  ClipFile,
  ClipMessage,
  ClipPayload,
  ClipSealed,
  RefusalCode,
  SaveClipRequest,
} from "#/shared/api";
import { KDF_ITERATIONS, type SiteLimits } from "#/shared/config";
import type * as SharedCrypto from "#/shared/crypto";
import type { ChannelDevice } from "#/shared/realtime";
import type * as SharedRealtime from "#/shared/realtime";

/** A save's body as the route reads it, before its checks between fields: a test may send one. */
export type SentSaveBody = v.InferInput<typeof SaveClipRequest>;

/**
 * One clip on a fake server, and fake Realtime channels the rendered editors join (one per clip
 * and one for the free name, as the server keys them), for the ClipEditor tests. The fakes import
 * only types from the modules they stand in for, so the
 * `vi.mock` factories in `mock-clip-modules.ts` can load them.
 */

export type Member = {
  key: string;
  /** The channel it joined: its clip's, or the free name's (`channelOf`). */
  channel: string;
  typing: boolean;
  onMessage: (m: ClipMessage) => void;
  onDevices: (devices: ChannelDevice[]) => void;
  onStatus: (status: SharedRealtime.ChannelStatus) => void;
};

/** A file uploaded to the clip, for a test that needs one attached. */
export const ATTACHED_FILE: ClipFile = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "notes.txt",
  mime: "text/plain",
  size: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
};

/** What a passphrase's key is made from, at the current count, as a session holds it. */
export const PASSPHRASE_SOURCE = { kind: "passphrase", kdfIterations: KDF_ITERATIONS } as const;

/** How a passphrase's key is made, as an encrypted clip under one is answered. */
export const PASSPHRASE_KEY = { keyKind: "passphrase", kdfIterations: KDF_ITERATIONS } as const;

/**
 * A clip as the server answers it, with `overrides`; encrypted and naming no key's kind, under a
 * passphrase's key at the current count.
 */
export function clipFixture(overrides: Partial<ClipPayload> = {}): ClipPayload {
  const passphrase = overrides.encrypted && overrides.keyKind === undefined;
  return {
    slug: "my-clip",
    content: "hello",
    state: null,
    encrypted: false,
    salt: null,
    ...(passphrase ? PASSPHRASE_KEY : { keyKind: null, kdfIterations: null }),
    burnAfterRead: false,
    version: 1,
    burnVersion: 0,
    expiryVersion: 0,
    keptDays: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    isOwner: true,
    files: [],
    updates: [],
    ...overrides,
  };
}

/**
 * A secret as `newLinkSecret` writes one, which a clip under a link's key is shared with: its key
 * check's (`world.clipLinkSecret`).
 */
export const LINK_SECRET = "AbC_-9xyzXYZ0123456789";

/** The passphrase tests type for an encrypted clip: its key check's (`world.clipPassphrase`). */
export const CLIP_PASSPHRASE = "s3cret";

/** A plain burn-after-read clip as a reader who may only reveal it is shown it. */
export const sealedClipFixture = (): ClipSealed => ({
  slug: "my-clip",
  sealed: true,
  encrypted: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: null,
  keyKind: null,
  kdfIterations: null,
  salt: null,
  keyCheck: null,
});

/** The clip encrypted under `salt`, holding "hello" sealed as `fakeCrypto` seals it. */
export const encryptedClip = (salt = "saltsaltsaltsalt") =>
  clipFixture({ encrypted: true, salt, content: "enc:hello" });

/**
 * A write the fake server carried out under an `Idempotency-Key`: the clip it changed, by its
 * `createdAt`, and for a burn, the clip as it burned; `deleted` for a deletion.
 */
export type CarriedOut = { createdAt: string; burned?: ClipPayload; deleted?: true };

type ExpiryRequest = {
  minutes: number;
  /** The expiry's version it was sent over. */
  base: number;
  answer: (expiresAt: string | null) => void;
  /** The change lands, but its answer never arrives. */
  loseAnswer: (expiresAt: string | null) => void;
  refuse: (status: number) => void;
};

function freshWorld() {
  return {
    clip: clipFixture() as ClipPayload | null,
    saves: 0,
    saveAttempts: 0,
    gets: 0,
    /** Every message a tab sent on the channel. */
    sent: [] as ClipMessage[],
    members: new Set<Member>(),
    /**
     * Whole saves whose content contains `marker`, and appends after which the clip's merged text
     * does, answer after `ms`, or once `until` settles; the write lands at once.
     */
    slow: null as { marker: string; ms?: number; until?: Promise<void> } | null,
    /** Saves the fake server hasn't answered yet. */
    savesInFlight: 0,
    /** When set, the next save commits but its answer never arrives. */
    loseNextAnswer: false,
    /**
     * How many of the next saves over the clip are refused as stale, as if another landed
     * first.
     */
    staleSaves: 0,
    /**
     * Texts another device saves, one just before each of the next text saves over the clip
     * arrives.
     */
    savedFirst: [] as string[],
    /** While set, every load fails with this status. */
    failGet: null as number | null,
    /** The ids of the last changes of each setting, as the server's row keeps them. */
    /** The writes carried out, by the `Idempotency-Key` each was sent under. */
    carriedOut: new Map<string, CarriedOut>(),
    /** The wait a failing load names (`Retry-After`), in ms. */
    failGetRetryAfterMs: null as number | null,
    /** While set, deleting the clip fails with this status. */
    failRemove: null as number | null,
    /** While set, deleting the clip waits for it before answering. */
    removeGate: null as Promise<void> | null,
    /** While set, every save fails with this status. */
    failSave: null as number | null,
    /** The Retry-After a failing save carries, if any. */
    failSaveRetryAfterMs: null as number | null,
    /** While set, joining the channel waits for it. */
    joinGate: null as Promise<void> | null,
    /**
     * The browser tab an editor opens in, whose keys `tabKeysHere` holds: every editor rendered
     * shares one tab, as after an in-app link, unless `inAnotherTab` opens it.
     */
    tab: {} as object,
    /** The tabs `newTab` opened beside `tab`. */
    otherTabs: [] as object[],
    /** The key `handOverKey` gave every tab, as each tab of a device that knows the passphrase. */
    handedOver: null as SharedCrypto.TabKey | null,
    /** Reveals the server took up (`api.reveal`), refused or not; a copy sent again counts once. */
    opens: 0,
    /** The passphrase an encrypted clip's key check is sealed under, as its creator chose it. */
    clipPassphrase: CLIP_PASSPHRASE,
    clipLinkSecret: LINK_SECRET,
    /** Messages the server announced. */
    announced: [] as ClipMessage[],
    /** Calls asking the channel for an owner badge. */
    badgeRequests: 0,
    /** How many of the next badge requests fail. */
    badgeFailures: 0,
    /** While set, the channel already has as many devices as may sync. */
    channelFull: false,
    /** Attempts to join the channel. */
    connects: 0,
    /** While set, a device past the limit waits for it before learning it is full. */
    fullGate: null as Promise<void> | null,
    /** How long encrypting text that starts with "slow", or bytes that hold it, takes. */
    slowEncryptMs: 0,
    /** Every save request, in order, and the clip name each went to. */
    bodies: [] as SentSaveBody[],
    slugs: [] as string[],
    /** The iteration count of every key derived. */
    derivedWith: [] as number[],
    /** While set, deriving a key fails, as in a browser without Web Crypto. */
    deriveFails: false,
    /** Keys kept on this device, by clip name. */
    storedKeys: new Map<string, SharedCrypto.StoredKey>(),
    /** While set, the device's key storage refuses every call, as a locked-down browser's may. */
    keyStoreFails: false,
    /** How many times a key began to be kept. */
    keyStoresBegun: 0,
    /** While set, keeping a key waits for it. */
    keyStoreGate: null as Promise<void> | null,
    /** While set, decrypting bytes that hold `marker` waits until `until` settles. */
    decryptHold: null as { marker: string; until: Promise<void> } | null,
    /** The tabs listening for a change to a kept key. */
    keyWatchers: new Set<() => void>(),
    /** How many of the next attempts to join the channel fail. */
    joinFailures: 0,
    /** While set, the server has no live sync: every grant is refused as unavailable. */
    liveSyncUnavailable: false,
    /**
     * While set, the host set live sync up wrong (no transport for its server, or none of its
     * settings): connecting rejects as `connectClipChannel` does, with `LiveSyncSetupError`.
     */
    liveSyncMisconfigured: false,
    /** While set, every upload is refused: with this code, at its status, or with this status. */
    failUpload: null as RefusalCode | number | null,
    /** The bodies of the uploads started, in order. */
    uploadBodies: [] as Blob[],
    /** While set, storage takes uploads; otherwise it never answers. */
    storageAnswers: false,
    /** While set, a save that changes burn-after-read waits for it before anything else. */
    burnGate: null as Promise<void> | null,
    /** While set, a save that changes burn-after-read lands, and its answer waits for it. */
    burnAnswerGate: null as Promise<void> | null,
    /** While set, a save that changes encryption waits for it before answering and announcing. */
    settingGate: null as Promise<void> | null,
    /** While set, a load answers once it settles, with the clip as it was when asked. */
    getGate: null as Promise<void> | null,
    /** The `Idempotency-Key` of each change of lifetime sent, copies included, in order. */
    lifetimeRequests: [] as string[],
    /** While set, a change of lifetime waits for it before it lands and answers. */
    lifetimeGate: null as Promise<void> | null,
    /** Expiry changes sent, in order, each waiting for the test to answer it. */
    expiryRequests: [] as ExpiryRequest[],
    /** GETs answered 304: the clip was as the tab held it. */
    unchangedGets: 0,
    /**
     * Updates appended since the stored state last folded them in, by the version each moved
     * the clip to, as the clip's `updates` hold them.
     */
    log: [] as { seq: number; update: string }[],
    /** The version up to which every update is folded into the stored state. */
    snapshotVersion: 0,
    /**
     * While set, an append past this many updates is refused as "logFull", not the server's
     * cap.
     */
    logCap: null as number | null,
    /** While set, an upload past this many files is refused as "filesFull", not the site's. */
    filesCap: null as number | null,
    /** While true, the site's files take all its room: an upload is refused as "storageFull". */
    siteStorageFull: false,
    /** The limits the site holds clips to, and tells (`siteTells`). */
    siteLimits: TEST_SITE_LIMITS as SiteLimits,
    /** While set, an append past this many bytes of updates is refused, not the server's cap. */
    logBytesCap: null as number | null,
    /**
     * The version that last wrote the clip's text and state, and what it wrote: one a test put
     * in `world.clip` itself counts as written at the clip's version, as a save would.
     */
    stateWrite: { version: 0, content: "hello", state: null as string | null },
    /** The save that wrote the clip's version, by its id; any other change leaves it behind. */
    lastSave: null as { id: string; version: number } | null,
    /** Stale refusals answered with what the device lacks to catch up; those without aren't. */
    caughtUp: 0,
    /**
     * While set, what the server announces reaches no device, as when its events channel
     * dropped.
     */
    announcementsLost: false,
  };
}

export const world = freshWorld();

/** The clip the fake server holds, for a test to change as another device would; throws if none. */
export function storedClip(): ClipPayload {
  if (world.clip === null) throw new Error("The fake server holds no clip");
  return world.clip;
}

/** Puts every field back to its start, so no test sees another's state. */
export function resetWorld() {
  Object.assign(world, freshWorld());
}
