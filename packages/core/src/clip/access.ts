import type { RefusalCode } from "./refusal.ts";

/**
 * Anyone with the clip's name may use a normal clip; the creator may do everything. Some settings
 * are creator-only, and the rest may not touch a burn-after-read clip until revealing (deleting)
 * it. An encrypted clip needs its key's proof for everything but a few of its creator's changes.
 * A read-only or write-only link grants only its own few actions (`canDo`).
 */
export type ClipAction =
  | "edit"
  | "extend"
  | "delete"
  | "attachFiles"
  | "readText"
  | "readFiles"
  /**
   * List the clip's read-only and write-only links, their secrets with them: a name-holder who
   * may read the clip. No link grants it: a link's holder never learns the clip's other links.
   */
  | "readLinks"
  | "liveSync"
  /** Receive the clip's live changes on its channel, sending nothing there. */
  | "followLive"
  /** Send text into the clip's queue, which a device holding its name merges. */
  | "sendEntries"
  /** Hand out, replace or turn off the clip's read-only and write-only links. */
  | "manageLinks"
  | "reveal"
  | "changeBurn"
  | "changeEncryption"
  | "changeLifetime";

/** An action a route refuses: reading the text never is, the clip comes back sealed instead. */
export type RefusableAction = Exclude<ClipAction, "readText">;

/**
 * What `canDo` asks of a clip: whether it burns after reading, and whether it is encrypted (its
 * key's write proof's hash kept, which a requester proves the key with).
 */
export type ClipKind = { burnAfterRead: boolean; encrypted: boolean };

/** What a link the creator hands out lets its holder do: read the clip, or send into it. */
export const LINK_KINDS = ["read", "write"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/**
 * Who asks. One holding the clip's name: whether it is the clip's creator (it holds the owner
 * token), and whether it proves the key of an encrypted clip (it sends that key's write proof;
 * of an unencrypted clip it proves nothing: false). Or one holding only a read-only or write-only
 * link (`link`), which is never the creator and proves no key: its link alone grants it.
 */
export type Requester =
  | { owner: boolean; provesKey: boolean; link?: undefined }
  | { owner: false; provesKey: false; link: LinkKind };

/**
 * The code a route refuses each action with when `canDo` denies one holding the clip's name, the
 * key's proof aside (`ownDeniedCode`).
 */
export const DENIED_CODE: Readonly<Record<RefusableAction, RefusalCode>> = {
  edit: "deniedEdit",
  extend: "deniedExtend",
  delete: "deniedDelete",
  attachFiles: "deniedAttachFiles",
  readFiles: "deniedReadFiles",
  // Denied to a name-holder only where the clip must be revealed first, as its files are.
  readLinks: "deniedReadFiles",
  liveSync: "deniedLiveSync",
  followLive: "deniedLiveSync",
  sendEntries: "deniedEdit",
  manageLinks: "deniedManageLinks",
  // Denied only where there is no clip to reveal.
  reveal: "notFound",
  changeBurn: "deniedChangeBurn",
  changeEncryption: "deniedChangeEncryption",
  changeLifetime: "deniedChangeLifetime",
};

/** On a name with no clip yet, anyone may wait on its channel to see the clip once created. */
const OPEN_WITHOUT_CLIP: ReadonlySet<ClipAction> = new Set(["liveSync", "followLive"]);

const CREATOR_ONLY: ReadonlySet<ClipAction> = new Set([
  "changeBurn",
  "changeEncryption",
  "changeLifetime",
  "manageLinks",
]);

/** Never on a burn-after-read clip, which one person reads once: a link is for many. */
const NEVER_ON_BURN: ReadonlySet<ClipAction> = new Set(["manageLinks"]);

/**
 * What each link grants, on a clip that doesn't burn after reading, encrypted or not: the link
 * stands for the key's proof, which a read-only link's holder can't make (it may read, never write)
 * and a write-only link's has no use for (what it sends is sealed to the clip, not under its key).
 */
const LINK_GRANTS: Readonly<Record<LinkKind, ReadonlySet<ClipAction>>> = {
  read: new Set(["readText", "readFiles", "followLive"]),
  write: new Set(["sendEntries"]),
};

/**
 * Whether a request by a link's holder is a use of the clip, which renews one kept while in use:
 * reading it is; sending into it is not, so a stranger with a write-only link can't keep it alive.
 */
const LINK_RENEWS: Readonly<Record<LinkKind, boolean>> = { read: true, write: false };

/** The kinds of link whose holders' requests renew a clip kept while in use (`LINK_RENEWS`). */
export const RENEWING_LINK_KINDS: readonly LinkKind[] = LINK_KINDS.filter((k) => LINK_RENEWS[k]);

/**
 * The kinds of link whose holders read the clip's text: on an encrypted clip, a link of one
 * carries a read slot, the content key wrapped under a key its secret makes; any other none.
 */
export const READING_LINK_KINDS: readonly LinkKind[] = LINK_KINDS.filter((k) =>
  LINK_GRANTS[k].has("readText"),
);

/**
 * The links of `links` whose holders follow the clip live (`followLive`), which its channels are
 * split by: turning one off or replacing it moves every device to new channels, so its holder's
 * token admits it nowhere it would still hear the clip.
 */
export const channelLinks = <L extends { kind: LinkKind }>(links: readonly L[]): L[] =>
  links.filter((link) => LINK_GRANTS[link.kind].has("followLive"));

/**
 * The kinds of link whose holders send entries into the clip: on an encrypted clip, a link of one
 * carries its code of the clip's entry public key (`entryKeyMac`), which its holder checks the
 * key it seals to against; any other none.
 */
export const SENDING_LINK_KINDS: readonly LinkKind[] = LINK_KINDS.filter((k) =>
  LINK_GRANTS[k].has("sendEntries"),
);

/** Open to anyone on any clip: revealing is how a burn-after-read clip is read by anyone else. */
const OPEN_ON_ANY_CLIP: ReadonlySet<ClipAction> = new Set(["reveal"]);

/**
 * What the creator of an encrypted clip may do without its key's proof: its settings that
 * touch no text, and deleting it. Anyone else, and every other action, needs the proof.
 */
const CREATOR_WITHOUT_KEY: ReadonlySet<ClipAction> = new Set([
  "delete",
  "changeBurn",
  "changeLifetime",
  "extend",
]);

/** `clip` is null when the name, or the link, has no active clip. */
export function canDo(action: ClipAction, clip: ClipKind | null, requester: Requester): boolean {
  if (requester.link) {
    return clip !== null && !clip.burnAfterRead && LINK_GRANTS[requester.link].has(action);
  }
  if (!clip) return OPEN_WITHOUT_CLIP.has(action);
  if (clip.burnAfterRead && NEVER_ON_BURN.has(action)) return false;
  return nameHolderCan(action, clip, requester);
}

function nameHolderCan(action: ClipAction, clip: ClipKind, requester: Requester): boolean {
  if (clip.encrypted && !requester.provesKey) {
    return requester.owner && CREATOR_WITHOUT_KEY.has(action);
  }
  if (requester.owner) return true;
  if (CREATOR_ONLY.has(action)) return false;
  if (OPEN_ON_ANY_CLIP.has(action)) return true;
  return !clip.burnAfterRead;
}

/**
 * The clip as `requester` may learn it from a response: one holding its name but proving none of
 * an encrypted clip's key learns nothing of whether it burns, so what it is told is decided as of
 * a clip that doesn't.
 */
function asKnownTo(clip: ClipKind | null, requester: Requester): ClipKind | null {
  return clip?.encrypted && !requester.provesKey ? { ...clip, burnAfterRead: false } : clip;
}

/**
 * Whether `requester` could do `action` once proving the clip's key: what it may be granted, or
 * told it needs the key for. Decided, for one proving none of an encrypted clip's key, as of a
 * clip that doesn't burn (`asKnownTo`); `canDo` still decides what it may do.
 */
export function canDoWithKey(
  action: ClipAction,
  clip: ClipKind | null,
  requester: Requester,
): boolean {
  // A link stands for a key's proof: proving one changes nothing of what it grants.
  if (requester.link) return canDo(action, clip, requester);
  return canDo(action, asKnownTo(clip, requester), { ...requester, provesKey: true });
}

/**
 * The code `action` is refused with whatever key `requester` could prove: "deniedByLink" for a
 * link's holder, whose link doesn't grant it, else the action's own (`DENIED_CODE`).
 */
export function ownDeniedCode(action: RefusableAction, requester: Requester): RefusalCode {
  return requester.link ? "deniedByLink" : DENIED_CODE[action];
}

/**
 * The code a route refuses `action` with when `canDo` denies it: "keyRequired" when the clip's
 * key's proof would let the requester do it (`canDoWithKey`, which tells one proving none of an
 * encrypted clip's key nothing of burning), else its own (`ownDeniedCode`).
 */
export function deniedCode(
  action: RefusableAction,
  clip: ClipKind | null,
  requester: Requester,
): RefusalCode {
  return canDoWithKey(action, clip, requester) ? "keyRequired" : ownDeniedCode(action, requester);
}
