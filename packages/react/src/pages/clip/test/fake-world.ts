import { channelLinks } from "@copypaste/core/access";
import type { DirectSignal } from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import type * as v from "valibot";
import type {
  ClipEntry,
  ClipFile,
  ClipLink,
  ClipMessage,
  ClipPayload,
  ClipSealed,
  RefusalCode,
  RekeyClipRequest,
  SaveClipRequest,
  TakenEntries,
} from "#/shared/api";
import { KDF_ITERATIONS, type SiteLimits } from "#/shared/config";
import type * as SharedCrypto from "#/shared/crypto";
import type { ChannelDevice } from "#/shared/realtime";
import type * as SharedRealtime from "#/shared/realtime";
import {
  fakeKeyFrom,
  passphraseSlotOf,
  proofOfRoot,
  rootOfKeyId,
  saltOf,
  slotKeyIdOf,
} from "./fake-keys";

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
  onDirect: (signal: DirectSignal) => void;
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
  wrappedKey: null,
};

/**
 * Like the server's `channelMark`, of what `channelOf` doesn't name itself: the read links among
 * `links`, in a fixed order. The server's mark moves with burn-after-read and the key too, which
 * the page compares marks only beside (`useRejoinOnMove`).
 */
export const channelMarkOf = (links: readonly Pick<ClipLink, "linkId" | "kind">[]) =>
  `read:${channelLinks(links)
    .map((link) => link.linkId)
    .sort()
    .join(",")}`;

/**
 * Gives the clip the server holds the links `links`, and the channels they split
 * (`channelMarkOf`), together, as every write of its links does on the server: the one place the
 * fake server writes them.
 */
export function holdLinks(links: readonly ClipLink[]) {
  world.links = [...links];
  if (world.clip) world.clip = { ...world.clip, channel: channelMarkOf(links) };
}

/**
 * A clip as the server returns it, with `overrides`; encrypted, opened by a
 * passphrase slot of `CLIP_PASSPHRASE` unless `overrides` names its slots.
 */
export function clipFixture(overrides: Partial<ClipPayload> = {}): ClipPayload {
  const keyId = overrides.keyId ?? null;
  const encrypted = overrides.encrypted === true && keyId !== null;
  return {
    slug: "my-clip",
    content: "hello",
    state: null,
    encrypted: false,
    keyId: null,
    pendingEntries: 0,
    keySlots: encrypted ? [passphraseSlotOf(keyId, CLIP_PASSPHRASE, KDF_ITERATIONS)] : [],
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
    channel: channelMarkOf([]),
    links: [],
    ...overrides,
  };
}

/**
 * A secret as `newLinkSecret` writes one, which a clip opened by a link alone is shared with: its
 * link slot's (`linkClip`).
 */
export const LINK_SECRET = "AbC_-9xyzXYZ0123456789";

/** The passphrase tests type for an encrypted clip: its passphrase slot's (`clipFixture`). */
export const CLIP_PASSPHRASE = "s3cret";

/** An unencrypted burn-after-read clip as a reader who may only reveal it is shown it. */
export const sealedClipFixture = (): ClipSealed => ({
  slug: "my-clip",
  sealed: true,
  encrypted: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  version: 1,
  expiresAt: null,
  keyId: null,
});

/**
 * The fields of a clip encrypted under the clip key `keyId`, opened by a
 * passphrase slot of `CLIP_PASSPHRASE`, as the server returns them.
 */
export const keyedBy = (keyId: string) => ({
  encrypted: true,
  keyId,
  keySlots: [passphraseSlotOf(keyId, CLIP_PASSPHRASE, KDF_ITERATIONS)],
});

/**
 * The fields of a clip given the new clip key `keyId` with a new passphrase, `passphrase`, whose
 * slot has a salt of its own: no slot key kept for the clip before opens it.
 */
export const newPassphraseFor = (keyId: string, passphrase: string) => ({
  encrypted: true,
  keyId,
  keySlots: [passphraseSlotOf(keyId, passphrase, KDF_ITERATIONS, { salt: saltOf(passphrase) })],
});

/** The clip encrypted under `keyId`, holding "hello" sealed as `fakeCrypto` seals it. */
export const encryptedClip = (keyId = "keyidkeyidkeyid0") =>
  clipFixture({ encrypted: true, keyId, content: "enc:hello" });

/** What a record of each kind of write holds beyond the clip, for its replay. */
type CarriedOutBy = {
  create: object;
  save: object;
  change_expiry: object;
  rekey: object;
  add_key_slot: object;
  delete: object;
  /** The clip as it burned. */
  reveal: { burned: ClipPayload };
  /** The link the write gave. */
  add_link: { linkId: string };
};
export type CarriedOutKind = keyof CarriedOutBy;

/**
 * A write the fake server carried out under an `Idempotency-Key`: the clip it changed, by its
 * `createdAt`, and which write it was, under the kind the server records it as
 * (`APPLIED_REQUEST_KINDS` in `packages/db/src/clip-requests.ts`).
 */
export type CarriedOut = {
  [K in CarriedOutKind]: { kind: K; createdAt: string } & CarriedOutBy[K];
}[CarriedOutKind];
/** A record of one of the kinds `K`. */
export type CarriedOutAs<K extends CarriedOutKind> = Extract<CarriedOut, { kind: K }>;

type ExpiryRequest = {
  minutes: number;
  /** The expiry's version it was sent over. */
  base: number;
  answer: (expiresAt: string | null) => void;
  /** The change commits, but its response never arrives. */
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
    /** Every direct transfer's signal a page sent, as it sent it. */
    directSent: [] as DirectSignal[],
    members: new Set<Member>(),
    /** The devices on a clip's events channel alone, granted no channel of its own. */
    eventListeners: new Set<Pick<Member, "channel" | "onMessage">>(),
    /**
     * Whole saves whose content contains `marker`, and appends after which the clip's merged text
     * does, respond after `ms`, or once `until` settles; the write commits at once.
     */
    slow: null as { marker: string; ms?: number; until?: Promise<void> } | null,
    /** Saves the fake server hasn't responded to yet. */
    savesInFlight: 0,
    /** When set, the next save commits but its response never arrives. */
    loseNextAnswer: false,
    /**
     * How many of the next saves over the clip are refused as stale, as if another committed
     * first.
     */
    staleSaves: 0,
    /**
     * How many of the next rekeys are refused as decided from other slots, as if another device
     * added or revoked one first.
     */
    slotsChangedRekeys: 0,
    /**
     * How many of the next rekeys are refused as replacing other links than the clip holds, as if
     * the tab held a version newer than the links it read.
     */
    linksChangedRekeys: 0,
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
    /** The clip's read-only and write-only links, oldest first, as the server lists them. */
    links: [] as ClipLink[],
    /** Each read-only link's read slot on an encrypted clip, by its id, as the server keeps it. */
    readSlots: new Map<string, string>(),
    /** The entries the clip holds unmerged, oldest first, as the server lists them. */
    entries: [] as ClipEntry[],
    /** The seq the last entry sent took. */
    entrySeq: 0,
    /** While set, the entries and their bytes the clip has room for, not the protocol's limits. */
    entryRoom: null as { entries: number; bytes: number } | null,
    /** Each clip key's entry key pair a create or a rekey sent, by the key's id. */
    entryKeys: new Map<string, { publicKey: string; wrappedPrivateKey: string }>(),
    /** How many times a clip's entries were asked for. */
    entryLists: 0,
    /** While true, asking for the clip's entries fails, as offline. */
    failEntries: false,
    /** The entries each drop named, in order, taken or not. */
    entryDrops: [] as TakenEntries[],
    /** Each write-only link's code of the entry public key, by its id, as the server keeps it. */
    entryKeyMacs: new Map<string, string>(),
    /** While set, a list of the clip's links asked now is answered once it resolves. */
    linksGate: null as Promise<void> | null,
    /** While set, listing the clip's links fails, as offline. */
    failLinks: false,
    /** The wait a failing load names (`Retry-After`), in ms. */
    failGetRetryAfterMs: null as number | null,
    /** While set, deleting the clip fails with this status. */
    failRemove: null as number | null,
    /** While set, deleting the clip waits for it before responding. */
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
    /** Reveals the server took up (`api.reveal`), refused or not; a retried copy counts once. */
    opens: 0,
    /**
     * The write proof of each clip key a tab gave a clip (a create, a rekey), by its id: the
     * server's hash of it. A test's clip key proves by its root secret's (`proofFor`).
     */
    proofs: new Map<string, string>(),
    /**
     * The write proof every call of the tab sends, for a test of the fakes alone; undefined: the
     * proof of the key the tab holds for the name (`tabKeysHere`), as the page's client sends it.
     */
    tabProof: undefined as string | null | undefined,
    /** Messages the server announced. */
    announced: [] as ClipMessage[],
    /** Calls asking the channel for an owner badge. */
    badgeRequests: 0,
    /** When (the fake clock's ms) the last owner badge was asked for. */
    lastBadgeAt: 0,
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
    /** Every change of the clip's key sent (`api.rekey`), copies included, in order. */
    rekeys: [] as RekeyClipRequest[],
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
    /**
     * The associated data each text the tab sealed is bound to, by the sealed text: `aadHash`'s,
     * or null for none. Text a test wrote itself is absent, and opens as any item.
     */
    textBoundTo: new Map<string, Set<number | null>>(),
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
    /** While set, storage takes uploads; otherwise it never responds. */
    storageAnswers: false,
    /** While set, a save that changes burn-after-read waits for it before anything else. */
    burnGate: null as Promise<void> | null,
    /** While set, a save that changes burn-after-read commits, and its response waits for it. */
    burnAnswerGate: null as Promise<void> | null,
    /** While set, a save that changes encryption waits for it before responding and announcing. */
    settingGate: null as Promise<void> | null,
    /** While set, a load responds once it settles, with the clip as it was when asked. */
    getGate: null as Promise<void> | null,
    /**
     * While set, a load reads the clip once it settles, by the proofs it carried when sent: a
     * request on its way while the clip changes.
     */
    getReadGate: null as Promise<void> | null,
    /** The `Idempotency-Key` of each change of lifetime sent, copies included, in order. */
    lifetimeRequests: [] as string[],
    /** While set, a change of lifetime waits for it before it commits and responds. */
    lifetimeGate: null as Promise<void> | null,
    /** Expiry changes sent, in order, each waiting for the test to respond to it. */
    expiryRequests: [] as ExpiryRequest[],
    /** GETs responded to with 304: the clip was as the tab held it. */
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
    /** While true, the site's database is as large as it may get: no clip is made ("siteFull"). */
    siteDatabaseFull: false,
    /**
     * While true, the device's address stored its day's worth: a write that would store more (a
     * new clip, an update, longer text, an upload) is refused as "addressBudgetSpent".
     */
    addressSpent: false,
    /**
     * While true, the device's address wrote its day's worth in saves of whole texts: another one
     * is refused as "addressBudgetSpent", however short; a create or an update appended isn't.
     */
    addressRewroteItsDay: false,
    /**
     * Why a read that sends the clip's text is refused: the device's address, or the site, sent its
     * day's worth. Null: none is. A clip unchanged, locked or sealed says none of its text, but
     * the server reads the last two whole, so they are refused too.
     */
    readsSpent: null as "addressReadsSpent" | "siteReadsSpent" | null,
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
    /** Stale refusals that carry what the device lacks to catch up; those without aren't. */
    caughtUp: 0,
    /**
     * While set, what the server announces reaches no device, as when its events channel
     * dropped.
     */
    announcementsLost: false,
  };
}

export const world = freshWorld();

/**
 * `clip` as the server holds one: encrypted exactly when under a key, opened by a
 * passphrase slot of `CLIP_PASSPHRASE` when a test that encrypted it named no slots of that key
 * (it kept those of the key before); unencrypted, with none. A test changing a clip's encryption
 * by hand writes only `encrypted` and `keyId`.
 */
export function asServerHolds(clip: ClipPayload): ClipPayload {
  const { keyId } = clip;
  const links = linksHeld();
  if (!clip.encrypted || keyId === null) return { ...clip, encrypted: false, keySlots: [], links };
  const ownSlots = clip.keySlots.filter((s) => (slotKeyIdOf(s.wrappedRoot) ?? keyId) === keyId);
  const keySlots = ownSlots.length > 0 ? ownSlots : keyedBy(keyId).keySlots;
  return { ...clip, keySlots, links };
}

/** The clip's links as a load names them (`ClipMeta.links`): `world.links`, by id and kind. */
const linksHeld = () => world.links.map(({ linkId, kind }) => ({ linkId, kind }));

/**
 * The clip as it is, without its text, as the response to a change of it holds it (`toMeta`): its
 * links as the server holds them.
 */
export function metaOf(clip: ClipPayload) {
  const { content: _content, state: _state, updates: _updates, ...meta } = clip;
  return { ...meta, links: linksHeld() };
}

/** The clip the fake server holds, for a test to change as another device would; throws if none. */
export function storedClip(): ClipPayload {
  if (world.clip === null) throw new Error("The fake server holds no clip");
  return world.clip;
}

/** The write proof of the clip key `keyId`, as the fake server holds its hash (`proofs`). */
export const proofFor = (keyId: string) =>
  world.proofs.get(keyId) ?? proofOfRoot(rootOfKeyId(keyId));

/**
 * `key` held as the clip key `keyId`, opened through a passphrase slot of its own, for a test of
 * what holds a key rather than of the key: its root secret and proof stand for none.
 */
export const heldOf = (
  key: CryptoKey,
  keyId: string,
  slots: SharedCrypto.HeldKey["slots"] = [],
): SharedCrypto.HeldKey => ({
  key,
  keyId,
  root: new Uint8Array(),
  secrets: fakeKeyFrom(`secrets of ${keyId}`),
  proof: `proof of ${keyId}`,
  opener: { kind: "passphrase", salt: `salt of ${keyId}`, keys: { unwrap: key, wrap: null } },
  slots,
});

/** Puts every field back to its start, so no test sees another's state. */
export function resetWorld() {
  Object.assign(world, freshWorld());
}
