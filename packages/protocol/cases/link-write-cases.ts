import type { LinkKind } from "@copypaste/core/access";
import { maxLinksOfKind } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "./test-site-limits.ts";

/**
 * The clip a link write finds: unencrypted ("plain") or encrypted, burning after reading or not,
 * expired or not, and how many read-only and write-only links it holds.
 */
export type LinkWriteClip = {
  keyed: "plain" | "encrypted";
  burning?: boolean;
  expired?: boolean;
  readLinks?: number;
  writeLinks?: number;
};

/**
 * What a link write was authorized against, beside the clip: its burn-after-read and its key as
 * read, each moved since when "Changed".
 */
type Authorized = { burnChanged?: boolean; keyChanged?: boolean };

/**
 * Giving a link (`add_clip_link_as_authorized`): of a kind, in place of none, of one of the clip's
 * links of that kind, of one of the other kind, or of one it no longer holds; a copy of a request
 * that committed already (`replayed`: the clip holds its record), or a request whose key the clip
 * holds another kind of write's record under (`otherWrite`).
 */
export type AddLinkCase = {
  when: string;
  clip: LinkWriteClip | null;
  add: Authorized & {
    kind: LinkKind;
    replaces?: "sameKind" | "otherKind" | "gone";
    replayed?: boolean;
    otherWrite?: boolean;
    /** Of the id the device chose, one of the clip's links has. */
    idTaken?: boolean;
  };
  outcome: "ok" | "gone" | "changed" | "replayed" | "taken" | "missing" | "full";
};

/**
 * Turning off a link (`remove_clip_link_as_authorized`): one of the clip's, or one it no longer
 * holds; `takes`, whether the clip's links and version change.
 */
export type RemoveLinkCase = {
  when: string;
  clip: LinkWriteClip | null;
  remove: Authorized & { link: "clip's" | "gone" };
  outcome: "ok" | "gone" | "changed";
  takes: boolean;
};

/**
 * The read-only and the write-only links the test site lets a clip hold, unlike each other; every
 * runner gives the write its kind's (`maxLinksOfKind`).
 */
const MAX = maxLinksOfKind(TEST_SITE_LIMITS, "read");
const MAX_WRITE = maxLinksOfKind(TEST_SITE_LIMITS, "write");
if (MAX_WRITE <= MAX)
  throw new Error("TEST_SITE_LIMITS must let a clip hold more write-only links");

const plain = { keyed: "plain" } as const;
const full = { keyed: "plain", readLinks: MAX } as const;
/** A clip holding more than the site's limit, which was lowered since it was given them. */
const over = { keyed: "plain", readLinks: MAX + 1 } as const;

/**
 * Giving a link and what `add_clip_link_as_authorized` returns for each, in the order it checks
 * them: the clip live, what the write was authorized against, the request's own record, the id the
 * device chose, the link replaced, the room: a link given beside the site's `maxLinksOfKind` of
 * its kind (`TEST_SITE_LIMITS`), never one in place of another. The SQL tests and the route
 * tests' double (`test/link-doubles.ts`) both run every case.
 */
export const ADD_LINK_CASES: readonly AddLinkCase[] = [
  { when: "a read-only link", clip: plain, add: { kind: "read" }, outcome: "ok" },
  {
    when: "a write-only link to an encrypted clip",
    clip: { keyed: "encrypted" },
    add: { kind: "write" },
    outcome: "ok",
  },
  { when: "a link to no clip", clip: null, add: { kind: "read" }, outcome: "gone" },
  {
    when: "a link to an expired clip",
    clip: { ...plain, expired: true },
    add: { kind: "read" },
    outcome: "gone",
  },
  {
    when: "a link to a clip whose burn-after-read moved",
    clip: plain,
    add: { kind: "read", burnChanged: true },
    outcome: "changed",
  },
  {
    when: "a link to a clip that burns after reading, as authorized",
    clip: { ...plain, burning: true },
    add: { kind: "read", burnChanged: true },
    outcome: "changed",
  },
  {
    when: "a link to a clip whose key moved",
    clip: { keyed: "encrypted" },
    add: { kind: "read", keyChanged: true },
    outcome: "changed",
  },
  {
    when: "a copy of a request that gave the link",
    clip: plain,
    add: { kind: "read", replayed: true },
    outcome: "replayed",
  },
  {
    // Not this request's: carried out as any other.
    when: "a link under a key another kind of write's record is under",
    clip: plain,
    add: { kind: "read", otherWrite: true },
    outcome: "ok",
  },
  {
    when: "a link of an id one of the clip's links has",
    clip: { ...plain, readLinks: 1 },
    add: { kind: "write", idTaken: true },
    outcome: "taken",
  },
  {
    when: "a link in place of one the clip no longer holds",
    clip: { ...plain, readLinks: 1 },
    add: { kind: "read", replaces: "gone" },
    outcome: "missing",
  },
  {
    when: "a link in place of one of the other kind",
    clip: { ...plain, writeLinks: 1 },
    add: { kind: "read", replaces: "otherKind" },
    outcome: "missing",
  },
  { when: `a link past ${MAX} of its kind`, clip: full, add: { kind: "read" }, outcome: "full" },
  {
    when: `a link in place of one of ${MAX} of its kind`,
    clip: full,
    add: { kind: "read", replaces: "sameKind" },
    outcome: "ok",
  },
  {
    when: `a link of the other kind beside ${MAX}`,
    clip: full,
    add: { kind: "write" },
    outcome: "ok",
  },
  {
    when: `a write-only link beside ${MAX} of them, the read-only links' most`,
    clip: { ...plain, writeLinks: MAX },
    add: { kind: "write" },
    outcome: "ok",
  },
  {
    when: `a write-only link past ${MAX_WRITE} of them`,
    clip: { ...plain, writeLinks: MAX_WRITE },
    add: { kind: "write" },
    outcome: "full",
  },
  {
    when: `a link past ${MAX + 1} of its kind, held since the limit was lowered`,
    clip: over,
    add: { kind: "read" },
    outcome: "full",
  },
  {
    when: `a link in place of one of ${MAX + 1}, held since the limit was lowered`,
    clip: over,
    add: { kind: "read", replaces: "sameKind" },
    outcome: "ok",
  },
];

/**
 * Turning off a link and what `remove_clip_link_as_authorized` returns for each, in the order it
 * checks them. The SQL tests and the route tests' double both run every case.
 */
export const REMOVE_LINK_CASES: readonly RemoveLinkCase[] = [
  {
    when: "one of the clip's links",
    clip: { ...plain, readLinks: 1 },
    remove: { link: "clip's" },
    outcome: "ok",
    takes: true,
  },
  {
    when: "a link already off",
    clip: { ...plain, readLinks: 1 },
    remove: { link: "gone" },
    outcome: "ok",
    takes: false,
  },
  {
    when: "a link of no clip",
    clip: null,
    remove: { link: "gone" },
    outcome: "gone",
    takes: false,
  },
  {
    when: "a link of a clip whose burn-after-read moved",
    clip: { ...plain, readLinks: 1 },
    remove: { link: "clip's", burnChanged: true },
    outcome: "changed",
    takes: false,
  },
  {
    when: "a link of a clip whose key moved",
    clip: { keyed: "encrypted", readLinks: 1 },
    remove: { link: "clip's", keyChanged: true },
    outcome: "changed",
    takes: false,
  },
];

/**
 * A change of a clip that holds a link, made by any write (`clips_drop_links`): its burn-after-read
 * turned on, or off; its key changed, encryption turned on or off; or its text alone.
 */
export type DropLinksCase = {
  when: string;
  clip: "plain" | "encrypted" | "burning";
  change: "burnOn" | "burnOff" | "newKey" | "encrypt" | "decrypt" | "text";
  drops: boolean;
};

/**
 * Whether a change drops the clip's links: once it turns burn-after-read or its key changes. The
 * SQL tests and the route tests' double of the trigger (`moveOn`) both run every case.
 */
export const DROP_LINKS_CASES: readonly DropLinksCase[] = [
  { when: "turns burn-after-read", clip: "plain", change: "burnOn", drops: true },
  { when: "stops burning after reading", clip: "burning", change: "burnOff", drops: false },
  { when: "changes its key", clip: "encrypted", change: "newKey", drops: true },
  { when: "turns encryption on", clip: "plain", change: "encrypt", drops: true },
  { when: "turns encryption off", clip: "encrypted", change: "decrypt", drops: true },
  { when: "changes its text alone", clip: "encrypted", change: "text", drops: false },
];
