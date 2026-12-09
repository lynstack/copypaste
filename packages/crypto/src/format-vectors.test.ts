// Known answers of the encryption format: values sealed once, under fixed inputs, which the code
// must open for as long as a stored clip holds their like. A label, a derivation, the order of an
// associated data's ids or a layout that changes fails here; a reader written in another language
// checks itself against the same values. A seal draws a random IV, so each is checked by opening.

import { describe, expect, it } from "vitest";
import { fromBase64, toBase64, toBase64url } from "./base64.ts";
import {
  type ContentItem,
  contentItemData,
  contentKey,
  fileChunkData,
  fileCipherKey,
  fileMetaData,
  linkAuthToken,
  linkSecretsKey,
  linkSlotKeys,
  type LinkSecretLabel,
  openLinkSecret,
  passphraseSlotKeys,
  readSlotKeys,
  type SlotLabel,
  unwrapContentKey,
  unwrapFileKey,
  unwrapRootSecret,
  writeProof,
} from "./clip-keys.ts";
import { entryKeyMac, isEntryKeyOfLink, openEntry, unwrapEntryPrivateKey } from "./entry-keys.ts";
import { fileOpener } from "./file-cipher.ts";
import * as cipher from "./passphrase-cipher.ts";

const bytes = (length: number, first: number) => Uint8Array.from({ length }, (_, i) => first + i);

// The fixed inputs every value below was sealed under.
const root = bytes(32, 0x00);
const keyId = toBase64(bytes(16, 0xa0));
const salt = toBase64(bytes(16, 0x10));
const secret = toBase64url(bytes(16, 0x20));
const fileKey = bytes(32, 0x40);
const slug = "notes";
const PASSPHRASE = "correct horse battery staple";
/** The count the passphrase slot below records: a slot opens at its own, whatever a new one's. */
const ITERATIONS = 1_000;

const UNREADABLE = { name: "OperationError" };
const content = await contentKey(root);
const utf8 = (data: ArrayBuffer | Uint8Array) => new TextDecoder().decode(data);

it("spells the fixed inputs as a reader in another language would", () => {
  expect({ keyId, salt, secret }).toEqual({
    keyId: "oKGio6SlpqeoqaqrrK2urw==",
    salt: "EBESExQVFhcYGRobHB0eHw==",
    secret: "ICEiIyQlJicoKSorLC0uLw",
  });
});

describe("what a secret makes without a random part", () => {
  it("is the same write proof of a root secret", async () => {
    expect(await writeProof(root)).toBe("HTqIZP6ZeHYCmIFr539Nk_aAUuwyq9G7N8ywijeigHA");
  });

  it("is the same token of a link's secret", async () => {
    expect(await linkAuthToken(secret)).toBe("uH2hSr5d2KHAH6ZFDTtExi7APNnfSDZPP3g6P8a2-N8");
  });
});

// One of each kind the content key seals: a kind added to `ContentItem` has no value here until
// one is sealed for it, and fails to compile.
const ITEMS: Record<ContentItem, string> = {
  text: "kpY21/m57+vWk4XPYtTRDNQoYCwXNtUOjE/XFUl1/zVYPq2whs6HrF3M5cwB",
  doc: "HBsRI+NLt4oMDB9r+aXoqdNuZFvxyYVjJZARHx5fppXB811h9TA+YfKTwos=",
  snapshot: "RrUxraLi9UOcelm39K8SLhVTqqOKLyGuQqvTyfq9hTAgmo87X8MLtHceYPoqSbh+Bg==",
  cursor: "I7DPYyYzzA7opG0w/iZE59dkSPBaqkkfuX4EvJvbOvwjxZ/szX5/seMMyKvFta8=",
  draft: "j5UFUpqa/l8CcHObGqFJ48xiQIDrF6LdkqMqh6yVq13XN06FF8d1Usp/CwaTRA==",
};

describe("a slot sealed before", () => {
  const PASSPHRASE_SLOT =
    "o+j3+uBJCJfdnrrFiByel53sF8oq3qgKh1hO2fQllpojl5DM5yYd2993BlBOBAe0F6/zaqmSG3DYtl/A";
  const LINK_SLOT =
    "7gYp1jVoVwNk/AlqQ8ouzVvjzNpu+o1KT+XECenCDOlEJv0dz2QMqXDD3TGlUjFwKSe9XS3OUiupRQG6";
  const READ_SLOT =
    "1vc+UgDtaFxan2f97GATNJBvwXYVYlnW3bx9Idyywl4uc8ya+cTOd+EIgG9hbmTJQF4NIKZ9cGDfMcwy";
  const passphraseSlot: SlotLabel = { slug, keyId, slotId: "slot-1", kind: "passphrase" };
  const linkSlot: SlotLabel = { slug, keyId, slotId: "slot-2", kind: "link" };

  it("gives the root secret to its passphrase", async () => {
    const keys = await passphraseSlotKeys(PASSPHRASE, salt, ITERATIONS);
    expect(await unwrapRootSecret(keys.unwrap, PASSPHRASE_SLOT, passphraseSlot)).toEqual(root);
  });

  it("gives the root secret to its secret link's secret", async () => {
    const keys = await linkSlotKeys(secret, salt);
    expect(await unwrapRootSecret(keys.unwrap, LINK_SLOT, linkSlot)).toEqual(root);
  });

  it("gives the content key to its read-only link's secret", async () => {
    const keys = await readSlotKeys(secret);
    const opened = await unwrapContentKey(keys.unwrap, READ_SLOT, keyId);
    // The key can't be read back: it is the content key when it opens what that key sealed.
    expect(await cipher.decryptText(opened, ITEMS.text, contentItemData("text", keyId))).toBe(
      "a text: xin chào",
    );
  });

  // What the reader sees of a wrong passphrase: the outcome a slot's key must keep too.
  it("opens under no other passphrase", async () => {
    const keys = await passphraseSlotKeys(`${PASSPHRASE}!`, salt, ITERATIONS);
    await expect(
      unwrapRootSecret(keys.unwrap, PASSPHRASE_SLOT, passphraseSlot),
    ).rejects.toMatchObject(UNREADABLE);
  });
});

describe("what the content key sealed before", () => {
  it.each(Object.entries(ITEMS) as [ContentItem, string][])(
    "opens as the %s it was sealed as",
    async (item, sealed) => {
      expect(await cipher.decryptText(content, sealed, contentItemData(item, keyId))).toBe(
        `a ${item}: xin chào`,
      );
    },
  );
});

describe("a file sealed before", () => {
  const WRAPPED_FILE_KEY =
    "JreCZWuuLNcaEcKoy/4JwLdDgjhv0ruoec4Na1TgowPzX62Y8LD1lEiMMwSltReb6bBBVa9F/glhnk6Y";
  const META =
    "TrU39AJbGvZRQJqdrlrVlbXAIMlzzt1oCIr8AKZ8g5c4IbNke3TztvglTtRQqhoGv7ynyDZanSduxc/U4RQONrgpsBs=";
  /** A whole file, short enough to be one chunk: its first and its last. */
  const BYTES = "metrxIaG05uZkAiroeBP32EEQR7cV4sFh/TkIo4EzAPejIuhY7hYP7Qk";
  /** A chunk sealed as a longer file's second, with more to follow. */
  const SECOND_CHUNK = "NR2iDjDPvjVwn6igLvJDhwqrNWm6spWnBwqaLqVhNJqHwurEP4sKEOAa";

  it("has its key under the content key", async () => {
    expect(await unwrapFileKey(content, WRAPPED_FILE_KEY, keyId)).toEqual(fileKey);
  });

  it("has its name and type under its own key", async () => {
    const key = await fileCipherKey(fileKey);
    expect(await cipher.decryptText(key, META, fileMetaData())).toBe(
      '{"name":"notes.txt","type":"text/plain"}',
    );
  });

  it("has its bytes under its own key, read as a stream", async () => {
    const opener = fileOpener(cipher, await fileCipherKey(fileKey));
    const sealed = new Response(fromBase64(BYTES)).body;
    if (sealed === null) throw new Error("A response of bytes has a body");
    expect(await new Response(sealed.pipeThrough(opener)).text()).toBe("a file's bytes");
  });

  it("has each chunk bound to its place and to whether another follows", async () => {
    const key = await fileCipherKey(fileKey);
    const chunk = fromBase64(SECOND_CHUNK);
    expect(utf8(await cipher.decryptBytes(key, chunk, fileChunkData(1, false)))).toBe(
      "a second chunk",
    );
  });
});

describe("a link's secret sealed before", () => {
  it.each<[string, LinkSecretLabel, string]>([
    [
      "a secret link's slot",
      { keyId, slotId: "slot-2" },
      "pNeg+gEA/xuCGyPJlHg7ccEhkUo+X9VCncgUewWKriWNNoYWtY2s8znGGGAvZzDUuBY=",
    ],
    [
      "a read-only link",
      { keyId, linkId: "link-1", kind: "read" },
      "+b0+WmAzUKLrboQxKAupGMlYBKBqBblPlGumue5mTH4cBMDQGhVTUfcHV05XzVjumUE=",
    ],
    [
      "a write-only link",
      { keyId, linkId: "link-2", kind: "write" },
      "46N0/j4ax1U5lmBcobVtbPuP2OaFYZiJV9laBs8nqJyH/Ucd38qGY8O/WZ06KsKpXBE=",
    ],
  ])("opens as the secret of %s", async (_, label, sealed) => {
    expect(await openLinkSecret(await linkSecretsKey(root), sealed, label)).toBe(secret);
  });
});

describe("an entry sealed before", () => {
  const PUBLIC_KEY =
    "BD219wixIl+UjaeyvdSLOCjrYvFEuo9u1O/0y3leEGgkPDeZqDzwIgjueu/L72Z/+UQ6QcT9pzwthQo/iQP56a8=";
  const WRAPPED_PRIVATE_KEY =
    "u19TYxmBAEJCsB73ibTWh90qTu9uv+sTVKjRw3uOXhSCFQxXux+de+uAQ4hfvJ+mNUjJv9A7vYJXO32f";
  const ENTRY =
    "BAP1Mp62CyXIBgCfigKkgm+Yfq+ig0ZqIuNx9V1eHGLiJj05tybUgLhfCJ6Ys9DeAci/or4LqTsSvmPj/vGICu/90jJKEeBeKgVR1EKPaKnUzdhrPIMGB7hvqkznhDTCcw+PeJFzzTPcW5LxdTivog==";
  const MAC = "VuCenOzyrN9ZzWPplDELhoQk12nkq/sRvX8hHpHQ3I0=";

  it("opens with the clip's entry private key, unwrapped, and its sender's link's secret", async () => {
    const opens = await unwrapEntryPrivateKey(content, WRAPPED_PRIVATE_KEY, keyId, PUBLIC_KEY);
    expect(await openEntry(opens, PUBLIC_KEY, ENTRY, keyId, secret)).toBe("an entry: xin chào");
  });

  it("was sealed to a key its link's code names", async () => {
    expect(await entryKeyMac(secret, PUBLIC_KEY, keyId)).toBe(MAC);
    expect(await isEntryKeyOfLink(secret, { publicKey: PUBLIC_KEY, keyId, mac: MAC })).toBe(true);
  });
});
