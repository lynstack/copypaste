import type { LinkKind } from "@copypaste/core/access";
import {
  ENTRY_KEY_MAC_LENGTH,
  MAX_CLIP_LINKS_OF_A_KIND,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  AddClipLinkRequest,
  AddClipLinkResponse,
  ClipLink,
  ClipLinkHeader,
  clipLinkHeader,
  ClipLinksResponse,
  linkFitsClip,
} from "./clip-links.ts";

const problem = (schema: v.GenericSchema, value: unknown) =>
  v.safeParse(schema, value, { abortEarly: true }).issues?.[0]?.message ?? null;

const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const PLAIN = "AbC_-9xyzXYZ0123456789";
const SEALED = `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`;
const LINK_ID = "77777777-7777-4777-8777-777777777777";
const READ_SLOT = `${"C".repeat(WRAPPED_KEY_LENGTH - 2)}==`;
const MAC = `${"M".repeat(ENTRY_KEY_MAC_LENGTH - 1)}=`;
const SHAPE = "Send linkId, kind, token, secret, readSlot, entryKeyMac and replaces.";
const add = {
  linkId: "66666666-6666-4666-8666-666666666666",
  kind: "read" as const,
  token: TOKEN,
  secret: PLAIN,
  readSlot: null,
  entryKeyMac: null,
  replaces: null,
};

/** `add` without its field `key`, as a device that leaves it out sends it. */
const without = (key: keyof typeof add) =>
  Object.fromEntries(Object.entries(add).filter(([name]) => name !== key));

describe("AddClipLinkRequest", () => {
  it.each([
    ["a read-only link with a secret as written", add],
    [
      "a write-only link with one sealed, in place of another",
      {
        ...add,
        kind: "write",
        secret: SEALED,
        entryKeyMac: MAC,
        replaces: LINK_ID,
      },
    ],
    [
      "a read-only link of an encrypted clip with its read slot",
      { ...add, secret: SEALED, readSlot: READ_SLOT },
    ],
  ])("takes %s", (_, body) => {
    expect(v.parse(AddClipLinkRequest, body)).toStrictEqual(body);
  });

  const SECRET = `secret must be a link's secret, or one sealed: ${SEALED_LINK_SECRET_LENGTH} characters of base64`;
  // [case, body, the first problem it names]
  it.each([
    ["no body of its shape", null, SHAPE],
    ["a link id that isn't one", { ...add, linkId: "l1" }, "linkId must be a link id"],
    ["another kind", { ...add, kind: "edit" }, 'kind must be "read" or "write"'],
    ["a token cut short", { ...add, token: TOKEN.slice(1) }, "token must be a link's token"],
    ["a token in base64", { ...add, token: `${TOKEN.slice(1)}+` }, "token must be a link's token"],
    ["a secret cut short", { ...add, secret: PLAIN.slice(1) }, SECRET],
    ["a sealed secret cut short", { ...add, secret: SEALED.slice(1) }, SECRET],
    [
      "a read slot cut short",
      { ...add, readSlot: READ_SLOT.slice(4) },
      `readSlot must be ${WRAPPED_KEY_LENGTH} characters of base64`,
    ],
    ["no read slot named", without("readSlot"), SHAPE],
    [
      "a code of the entry public key cut short",
      { ...add, entryKeyMac: MAC.slice(4) },
      `entryKeyMac must be ${ENTRY_KEY_MAC_LENGTH} characters of base64`,
    ],
    ["no code of the entry public key named", without("entryKeyMac"), SHAPE],
    [
      "a replaced link that isn't an id",
      { ...add, replaces: "l1" },
      "replaces must be a link id or null",
    ],
    ["no replaced link named", without("replaces"), SHAPE],
  ])("refuses %s", (_, body, message) => {
    expect(problem(AddClipLinkRequest, body)).toBe(message);
  });
});

describe("linkFitsClip", () => {
  // [case, encrypted, the link, fits]
  it.each([
    ["a read-only link as written, of an unencrypted clip", false, add, true],
    [
      "a write-only link as written, of an unencrypted clip",
      false,
      { ...add, kind: "write" },
      true,
    ],
    ["a sealed secret, of an unencrypted clip", false, { ...add, secret: SEALED }, false],
    ["a read slot, of an unencrypted clip", false, { ...add, readSlot: READ_SLOT }, false],
    [
      "a read-only link sealed with its slot",
      true,
      { ...add, secret: SEALED, readSlot: READ_SLOT },
      true,
    ],
    ["a read-only link sealed, without its slot", true, { ...add, secret: SEALED }, false],
    ["a read-only link as written, with a slot", true, { ...add, readSlot: READ_SLOT }, false],
    [
      "a write-only link sealed with its code of the entry public key",
      true,
      { ...add, kind: "write", secret: SEALED, entryKeyMac: MAC },
      true,
    ],
    [
      "a write-only link sealed, without that code",
      true,
      { ...add, kind: "write", secret: SEALED },
      false,
    ],
    [
      "a write-only link sealed, with a slot",
      true,
      { ...add, kind: "write", secret: SEALED, entryKeyMac: MAC, readSlot: READ_SLOT },
      false,
    ],
    [
      "a read-only link sealed with a code of the entry public key",
      true,
      { ...add, secret: SEALED, readSlot: READ_SLOT, entryKeyMac: MAC },
      false,
    ],
    [
      "a write-only link as written with that code, of an unencrypted clip",
      false,
      { ...add, kind: "write", entryKeyMac: MAC },
      false,
    ],
  ] as const)("takes %s: %s", (_, encrypted, link, fits) => {
    expect(linkFitsClip(encrypted, link)).toBe(fits);
  });
});

describe("the links responses", () => {
  const link = (i: number, kind: LinkKind) => ({
    linkId: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
    kind,
    secret: PLAIN,
    keyId: null,
  });
  const full = Array.from({ length: MAX_CLIP_LINKS_OF_A_KIND }, (_, i) => [
    link(2 * i, "read"),
    link(2 * i + 1, "write"),
  ]).flat();

  it("take every link a clip holds, and no more", () => {
    expect(v.parse(ClipLinksResponse, { links: full })).toStrictEqual({ links: full });
    expect(v.is(ClipLinksResponse, { links: [...full, link(99, "read")] })).toBe(false);
    expect(v.parse(AddClipLinkResponse, { linkId: LINK_ID, links: [] })).toStrictEqual({
      linkId: LINK_ID,
      links: [],
    });
  });

  it("names a sealed secret's key", () => {
    const sealed = { ...link(1, "read"), secret: SEALED, keyId: "a".repeat(16) };
    expect(v.parse(ClipLink, sealed)).toStrictEqual(sealed);
    expect(v.is(ClipLink, { ...sealed, keyId: "k" })).toBe(false);
  });
});

describe("ClipLinkHeader", () => {
  it.each([
    ["read", "r1"],
    ["write", "w1"],
  ] as const)("reads a %s link's header, as clipLinkHeader writes it", (kind, part) => {
    expect(clipLinkHeader(kind, TOKEN)).toBe(`${part}${TOKEN}`);
    expect(v.parse(ClipLinkHeader, `${part}${TOKEN}`)).toEqual({ kind, token: TOKEN });
  });

  it.each([
    ["another kind", `k1${TOKEN}`],
    ["another version", `r2${TOKEN}`],
    ["a token cut short", `r1${TOKEN.slice(1)}`],
    ["a token in base64", `r1${TOKEN.slice(1)}+`],
    ["no token", "r1"],
  ])("refuses %s", (_, header) => {
    expect(v.is(ClipLinkHeader, header)).toBe(false);
  });
});
