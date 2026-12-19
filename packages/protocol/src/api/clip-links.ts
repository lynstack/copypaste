import {
  LINK_KINDS,
  READING_LINK_KINDS,
  SENDING_LINK_KINDS,
  type LinkKind,
} from "@copypaste/core/access";
import { LINK_PARTS, LINK_SECRET_PATTERN } from "@copypaste/core/clip-link";
import {
  ENTRY_KEY_MAC_LENGTH,
  MAX_CLIP_LINKS,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import * as v from "valibot";
import { fixedBase64, keyId, uuid } from "./clip-fields.ts";
import { ClipFile } from "./clip-responses.ts";

/**
 * A read-only or write-only link's token (`linkAuthToken`): 32 bytes, base64url without padding.
 * The server keeps only its hash.
 */
export const LINK_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** What a link lets its holder do: read the clip, or send into it. */
export const ClipLinkKind = v.picklist(
  LINK_KINDS,
  `kind must be ${LINK_KINDS.map((kind) => `"${kind}"`).join(" or ")}`,
);
export type ClipLinkKind = v.InferOutput<typeof ClipLinkKind>;

const SECRET_MESSAGE = `secret must be a link's secret, or one sealed: ${SEALED_LINK_SECRET_LENGTH} characters of base64`;

/**
 * A link's secret as the clip keeps it: as written (`LINK_SECRET_PATTERN`) for an unencrypted
 * clip, sealed under the links' secrets key of an encrypted clip's key, bound to the link's id
 * (`sealLinkSecret`).
 */
const LinkSecret = v.union(
  [
    v.pipe(v.string(), v.regex(LINK_SECRET_PATTERN)),
    fixedBase64("secret", SEALED_LINK_SECRET_LENGTH),
  ],
  SECRET_MESSAGE,
);

/**
 * A link as a device gives one: the id it chose (which its sealed secret is bound to, as a slot's;
 * refused with 409 and code "linkTaken" when the clip has a link of it), its kind, the token its
 * secret makes (which the server keeps only hashed), its secret as the clip keeps it, a
 * read-only link's read slot on an encrypted clip, and a write-only link's code of an encrypted
 * clip's entry public key (`entryKeyMac`).
 */
const NewLinkFields = {
  linkId: uuid("linkId must be a link id"),
  kind: ClipLinkKind,
  token: v.pipe(
    v.string("token must be a link's token"),
    v.regex(LINK_TOKEN_RE, "token must be a link's token"),
  ),
  secret: LinkSecret,
  readSlot: v.nullable(fixedBase64("readSlot", WRAPPED_KEY_LENGTH)),
  entryKeyMac: v.nullable(fixedBase64("entryKeyMac", ENTRY_KEY_MAC_LENGTH)),
};

/** A link a rekey gives the clip in place of one of its own (`RekeyClipRequest.links`). */
export const NewClipLink = v.object(
  NewLinkFields,
  "Send each link's linkId, kind, token, secret, readSlot and entryKeyMac.",
);
export type NewClipLink = v.InferOutput<typeof NewClipLink>;

/**
 * Body of `POST /api/clip/links`: gives the clip a link of `kind`, by the token its secret makes
 * (`token`, which the server keeps only hashed) and the secret as the clip keeps it (`secret`, as
 * written on an unencrypted clip, sealed under the links' secrets key of an encrypted one's;
 * refused with 409 and code "encryption" in the other form), in place of its link `replaces` when
 * one is named
 * (refused with 409 and code "linksChanged" unless the clip still holds it, of that kind).
 * Refused with 409 and code "linksFull" when it replaces none and the clip holds the site's
 * `maxLinksOfKind` of that kind. A read-only link of an encrypted clip carries its read slot
 * (`readSlot`, the content key wrapped under a key its secret makes, `wrapContentKey`); any other
 * none (refused with 409 and code "encryption" otherwise). A write-only link of an encrypted clip
 * carries its code of the clip's entry public key (`entryKeyMac`); any other none (refused the
 * same). Its creator's alone, never on a
 * burn-after-read clip, with the key's proof on an encrypted one (`manageLinks`).
 */
export const AddClipLinkRequest = v.object(
  {
    ...NewLinkFields,
    replaces: v.nullable(uuid("replaces must be a link id or null")),
  },
  "Send linkId, kind, token, secret, readSlot, entryKeyMac and replaces.",
);
export type AddClipLinkRequest = v.InferOutput<typeof AddClipLinkRequest>;

/**
 * Whether `link` is in the form a clip, `encrypted` or not, keeps a link in: its secret as written
 * on an unencrypted clip, sealed on an encrypted one, where a link whose holder reads the text
 * (`READING_LINK_KINDS`) carries its read slot too, and no other link one, and a link whose holder
 * sends into the clip (`SENDING_LINK_KINDS`) its code of the entry public key, and no other link
 * one. The server refuses any other with 409 and code "encryption".
 */
export function linkFitsClip(
  encrypted: boolean,
  link: Pick<NewClipLink, "kind" | "secret" | "readSlot" | "entryKeyMac">,
): boolean {
  const slotted = READING_LINK_KINDS.includes(link.kind) && encrypted;
  const coded = SENDING_LINK_KINDS.includes(link.kind) && encrypted;
  return (
    LINK_SECRET_PATTERN.test(link.secret) !== encrypted &&
    (link.readSlot !== null) === slotted &&
    (link.entryKeyMac !== null) === coded
  );
}

/**
 * A link the clip holds, as a device holding its name reads it: its id, its kind, and its secret
 * as the clip keeps it, sealed under the links' secrets key of the clip key `keyId` (null: as
 * written, on an unencrypted clip).
 */
export const ClipLink = v.object({
  linkId: uuid("linkId must be a link id"),
  kind: ClipLinkKind,
  secret: LinkSecret,
  keyId: v.nullable(keyId("keyId must be a valid key id or null")),
});
export type ClipLink = v.InferOutput<typeof ClipLink>;

/** The links a clip holds, in the order they were given. */
export const ClipLinks = v.pipe(v.array(ClipLink), v.maxLength(MAX_CLIP_LINKS));

/**
 * Response to `POST /api/clip/links`: the new link's id, and the clip's links as they are now. A
 * retry's names the link its first copy gave, which `links` lacks once it was replaced or turned
 * off since.
 */
export const AddClipLinkResponse = v.object({ linkId: uuid("linkId"), links: ClipLinks });
export type AddClipLinkResponse = v.InferOutput<typeof AddClipLinkResponse>;

/**
 * The clip's links, to one that may list them (`readLinks`, `GET /api/clip/links`), and in
 * response to `DELETE /api/clip/links/[linkId]`, whether or not it still held the one named (a
 * link already off is done).
 */
export const ClipLinksResponse = v.object({ links: ClipLinks });
export type ClipLinksResponse = v.InferOutput<typeof ClipLinksResponse>;

/**
 * The header a link's holder names the clip by, in place of its name (`CLIP_NAME_HEADER`): the
 * link's kind (`LINK_PARTS`) and its token (`linkAuthToken`), as `clipLinkHeader` writes them.
 * The kind it names is checked against the link's own.
 */
export const CLIP_LINK_HEADER = "x-clip-link";

/** `CLIP_LINK_HEADER`'s value for the link of `kind` whose token is `token`. */
export const clipLinkHeader = (kind: LinkKind, token: string) => `${LINK_PARTS[kind]}${token}`;

const KIND_OF_PART = Object.fromEntries(
  Object.entries(LINK_PARTS).map(([kind, part]) => [part, kind as LinkKind]),
);

/** `CLIP_LINK_HEADER` read: the link's kind and its token. */
export const ClipLinkHeader = v.pipe(
  v.string(),
  v.check(
    (value) => value.slice(0, 2) in KIND_OF_PART && LINK_TOKEN_RE.test(value.slice(2)),
    `${CLIP_LINK_HEADER} must name a link's kind and its token`,
  ),
  v.transform((value) => ({
    kind: KIND_OF_PART[value.slice(0, 2)] as LinkKind,
    token: value.slice(2),
  })),
);

/**
 * A clip as a read-only link's holder reads it (`GET /api/clip/by-link`): its text (sealed like a
 * whole clip's, under the key `keyId` of an encrypted one), its files, which clip it is, at which
 * version, and until when, and on an encrypted clip the link's own read slot (`readSlot`), which
 * the link's secret opens to the content key. Never its name, its creator, its settings or its
 * key's slots.
 */
export const LinkedClip = v.object({
  content: v.string(),
  state: v.nullable(v.string()),
  /** Yjs updates beyond `state`, oldest first, sealed like `content`. */
  updates: v.array(v.string()),
  encrypted: v.boolean(),
  keyId: v.nullable(keyId("keyId must be a valid key id or null")),
  version: v.number(),
  createdAt: v.string(),
  updatedAt: v.string(),
  /** Null for a clip kept while in use, whose expiry an open or a write moves, once a day. */
  expiresAt: v.nullable(v.string()),
  files: v.array(ClipFile),
  /**
   * Names the clip's live-sync channels as they are (`ClipMeta.channel`): a holder watches them
   * again when it changes, as giving, replacing or turning off a read link moves them.
   */
  channel: v.string(),
  /** The link's read slot (`wrapContentKey`) on an encrypted clip; null on an unencrypted one. */
  readSlot: v.nullable(fixedBase64("readSlot", WRAPPED_KEY_LENGTH)),
});
export type LinkedClip = v.InferOutput<typeof LinkedClip>;

/**
 * From `POST /api/clip/by-link/realtime`: a token to watch the clip's channel (`watchTopic`,
 * its broadcasts alone) and hear its events, for a read-only link's holder, which sends nothing
 * and is seen by no device. `forClip` names the clip the channels belong to, under its key
 * (`keyId`, null while unencrypted), and the channels granted (`channel`, as `LinkedClip.channel`
 * names them), which a holder compares with the clip as it loads it. `expiresAt` is in Unix
 * seconds; `issuedAt` the server's clock in Unix ms.
 */
export const LinkRealtimeGrant = v.object({
  watchTopic: v.string(),
  eventsTopic: v.string(),
  forClip: v.object({ createdAt: v.string(), keyId: v.nullable(v.string()), channel: v.string() }),
  token: v.string(),
  expiresAt: v.number(),
  issuedAt: v.number(),
});
export type LinkRealtimeGrant = v.InferOutput<typeof LinkRealtimeGrant>;

/** Response to `GET /api/clip/by-link`. */
export const LinkedClipResponse = v.object({ clip: LinkedClip });
export type LinkedClipResponse = v.InferOutput<typeof LinkedClipResponse>;
