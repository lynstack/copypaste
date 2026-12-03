import { WRAPPED_KEY_LENGTH } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import * as clipKeysModule from "@copypaste/crypto/clip-keys";
import * as entryKeysModule from "@copypaste/crypto/entry-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { AddClipLinkRequest } from "@copypaste/protocol/api";
import { defined } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { createClipKeys } from "./clip-key.ts";
import { createLinkKeys, linkedKeyOf } from "./link-keys.ts";
import { createSealing } from "./sealing.ts";

const keyCipher = { ...clipKeysModule, ...entryKeysModule, newLinkSecret };
const links = createLinkKeys(keyCipher);
const keys = createClipKeys(keyCipher);
const sealing = createSealing(cipher);
const clipKey = await keys.newClipKey();
const { publicKey: entryPublicKey } = await keys.newEntryKey(clipKey);
/** The encrypted clip a link is given for. */
const linked = { clipKey, entryPublicKey };

describe("newLink", () => {
  it("gives an unencrypted clip's link its secret as written, and no read slot", async () => {
    const { secret, link } = await links.newLink("read", null);
    expect(link).toEqual({
      linkId: expect.any(String),
      kind: "read",
      token: await clipKeysModule.linkAuthToken(secret),
      secret,
      readSlot: null,
      entryKeyMac: null,
    });
    expect(v.is(AddClipLinkRequest, { ...link, replaces: null })).toBe(true);
  });

  it("seals an encrypted clip's link's secret, beside a read slot its secret opens to the clip's text", async () => {
    const { secret, link } = await links.newLink("read", linked);
    expect(link.token).toBe(await clipKeysModule.linkAuthToken(secret));
    expect(link.secret).not.toBe(secret);
    expect(link.readSlot).toHaveLength(WRAPPED_KEY_LENGTH);
    expect(v.is(AddClipLinkRequest, { ...link, replaces: null })).toBe(true);
    // Its holder opens what the clip's key sealed, though it never holds the root secret.
    const empty = new Uint8Array();
    const text = { text: "hello", state: empty, snapshot: empty, createdAt: null };
    const sealed = await sealing.sealText(clipKey, text);
    const held = { secret, encrypted: true };
    const readKey = defined(await links.readKeyOf(held, { keyId: clipKey.keyId, ...link }));
    const opened = await sealing.openText({ ...sealed, state: null, updates: [] }, readKey);
    expect(opened.text).toBe("hello");
    // Every device opening the clip gives it again.
    const kept = {
      linkId: link.linkId,
      kind: link.kind,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf(clipKey, kept)).toEqual({ secret, encrypted: true });
  });
});

describe("newLink, of a read-only link", () => {
  it("gives an encrypted clip's read-only link no code of the entry public key", async () => {
    expect((await links.newLink("read", linked)).link.entryKeyMac).toBeNull();
  });
});

describe("linkedKeyOf", () => {
  const meta = { keyId: clipKey.keyId };

  it("is nothing for an unencrypted clip, whatever key is held", () => {
    expect(linkedKeyOf(clipKey, { keyId: null }, null)).toBeNull();
  });

  it("is an encrypted clip's key and the entry public key it is given with", () => {
    expect(linkedKeyOf(clipKey, meta, entryPublicKey)).toEqual(linked);
    expect(linkedKeyOf(clipKey, meta, null)).toEqual({ clipKey, entryPublicKey: null });
  });

  it.each([
    ["no key held", null, meta],
    ["a key that isn't the clip's", clipKey, { keyId: "AAAAAAAAAAAAAAAAAAAAAA==" }],
  ])("throws with %s", (_, held, clip) => {
    expect(() => linkedKeyOf(held, clip, entryPublicKey)).toThrow(
      "An encrypted clip's link is given under its key",
    );
  });
});

describe("newLink, without the clip's entry public key", () => {
  const under = { clipKey, entryPublicKey: null };

  it("gives a read-only link, which sends nothing", async () => {
    expect((await links.newLink("read", under)).link.readSlot).not.toBeNull();
  });

  it("gives no link its holder sends by, as its code would be of no key", async () => {
    await expect(links.newLink("write", under)).rejects.toThrow(
      "A link its holder sends by is given with the clip's entry public key",
    );
  });
});

describe("newLink, of a write-only link", () => {
  it("seals an encrypted clip's write-only link's secret, giving it no read slot", async () => {
    const { secret, link } = await links.newLink("write", linked);
    expect(link).toMatchObject({ kind: "write", readSlot: null });
    // Its holder seals only to the entry public key its giver made the code of.
    const entryKey = { publicKey: entryPublicKey, keyId: clipKey.keyId };
    const mac = defined(link.entryKeyMac ?? undefined);
    expect(await entryKeysModule.isEntryKeyOfLink(secret, { ...entryKey, mac })).toBe(true);
    const other = await keys.newEntryKey(clipKey);
    expect(
      await entryKeysModule.isEntryKeyOfLink(secret, {
        ...entryKey,
        publicKey: other.publicKey,
        mac,
      }),
    ).toBe(false);
    expect(v.is(AddClipLinkRequest, { ...link, replaces: null })).toBe(true);
    const kept = {
      linkId: link.linkId,
      kind: link.kind,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf(clipKey, kept)).toEqual({ secret, encrypted: true });
  });
});

describe("heldLinkOf", () => {
  it("gives an unencrypted clip's link's secret as written, holding no key", async () => {
    const { secret, link } = await links.newLink("read", null);
    const kept = { linkId: link.linkId, kind: link.kind, secret: link.secret, keyId: null };
    expect(await links.heldLinkOf(null, kept)).toEqual({ secret, encrypted: false });
  });

  // A server listing an encrypted clip's link as written could have chosen its secret itself.
  it("gives no link kept as written beside a clip key", async () => {
    const { link } = await links.newLink("write", null);
    const kept = { linkId: link.linkId, kind: link.kind, secret: link.secret, keyId: null };
    expect(await links.heldLinkOf(clipKey, kept)).toBeNull();
  });

  it.each([
    ["no key held", null],
    ["another clip key", { ...clipKey, keyId: "AAAAAAAAAAAAAAAAAAAAAA==" }],
  ])("opens no sealed secret with %s", async (_, held) => {
    const { link } = await links.newLink("read", linked);
    const kept = {
      linkId: link.linkId,
      kind: link.kind,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf(held, kept)).toBeNull();
  });

  // A read-only link's holder holds the content key alone: no link's secret, which opens the
  // root secret's slots, opens under it.
  it("opens no sealed secret under the content key alone", async () => {
    const { link } = await links.newLink("read", linked);
    const kept = {
      linkId: link.linkId,
      kind: link.kind,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf({ ...clipKey, secrets: clipKey.key }, kept)).toBeNull();
  });

  // A server handing out one link's sealed secret as another's gets nothing opened.
  it("opens no secret sealed as another link's", async () => {
    const { link } = await links.newLink("read", linked);
    const other = await links.newLink("read", linked);
    const kept = {
      linkId: other.link.linkId,
      kind: link.kind,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf(clipKey, kept)).toBeNull();
  });

  // A server listing a read-only link as a write-only one gets nothing opened, and so on.
  it("opens no secret sealed as another kind of link's of its id", async () => {
    const { link } = await links.newLink("read", linked);
    const kept = {
      linkId: link.linkId,
      kind: "write" as const,
      secret: link.secret,
      keyId: clipKey.keyId,
    };
    expect(await links.heldLinkOf(clipKey, kept)).toBeNull();
  });

  it("gives each new link an id of its own", async () => {
    const [a, b] = await Promise.all([links.newLink("read", null), links.newLink("read", null)]);
    expect(a.link.linkId).not.toBe(b.link.linkId);
  });
});

describe("sendersOf", () => {
  /** A link as the clip keeps it, of a new link given under `under`. */
  const keptOf = async (kind: "read" | "write", under: typeof linked | null) => {
    const { secret, link } = await links.newLink(kind, under);
    const keyId = under === null ? null : clipKey.keyId;
    return { secret, kept: { linkId: link.linkId, kind, secret: link.secret, keyId } };
  };

  it("gives the secrets of an encrypted clip's write-only links, and of no read-only link", async () => {
    const [first, read, second] = await Promise.all([
      keptOf("write", linked),
      keptOf("read", linked),
      keptOf("write", linked),
    ]);
    expect(await links.sendersOf(clipKey, [first.kept, read.kept, second.kept])).toEqual([
      first.secret,
      second.secret,
    ]);
  });

  // A secret listed as written is one the server could have chosen: a device opening an
  // encrypted clip's entries with it would merge what the server sealed itself.
  it("gives none listed as written, or under another key, beside an encrypted clip's own", async () => {
    const [own, plain, other] = await Promise.all([
      keptOf("write", linked),
      keptOf("write", null),
      keptOf("write", linked),
    ]);
    const underAnother = { ...other.kept, keyId: "AAAAAAAAAAAAAAAAAAAAAA==" };
    expect(await links.sendersOf(clipKey, [plain.kept, underAnother, own.kept])).toEqual([
      own.secret,
    ]);
  });

  it("gives none for an unencrypted clip, whose entries are taken as written", async () => {
    const { kept } = await keptOf("write", null);
    expect(await links.sendersOf(null, [kept])).toEqual([]);
  });

  it("gives none whose secret the key held doesn't open", async () => {
    const { kept } = await keptOf("write", linked);
    expect(await links.sendersOf(null, [kept])).toEqual([]);
    expect(await links.sendersOf({ ...clipKey, secrets: clipKey.key }, [kept])).toEqual([]);
  });
});

describe("holderLinkOf", () => {
  it("names the link by the token the secret given makes, the one the clip keeps", async () => {
    const { secret, link } = await links.newLink("write", linked);
    expect(await links.holderLinkOf("write", secret)).toEqual({ kind: "write", token: link.token });
  });
});

describe("readKeyOf", () => {
  it("reads an unencrypted clip under no key", async () => {
    const held = { secret: newLinkSecret(), encrypted: false };
    expect(await links.readKeyOf(held, { keyId: null, readSlot: null })).toBeNull();
  });

  // A server handing over text as written in place of an encrypted clip's.
  it("refuses an unencrypted clip by a link that says its clip is encrypted", async () => {
    const held = { secret: newLinkSecret(), encrypted: true };
    await expect(links.readKeyOf(held, { keyId: null, readSlot: null })).rejects.toThrow(
      "The clip isn't encrypted as its link says",
    );
  });

  it("refuses an encrypted clip by a link that says its clip is not", async () => {
    const { secret, link } = await links.newLink("read", linked);
    await expect(
      links.readKeyOf(
        { secret, encrypted: false },
        { keyId: clipKey.keyId, readSlot: link.readSlot },
      ),
    ).rejects.toThrow("The clip isn't encrypted as its link says");
  });

  it("refuses an encrypted clip naming no read slot", async () => {
    await expect(
      links.readKeyOf(
        { secret: newLinkSecret(), encrypted: true },
        { keyId: clipKey.keyId, readSlot: null },
      ),
    ).rejects.toThrow("An encrypted clip's link has no read slot");
  });

  it.each([
    ["another link's secret", newLinkSecret(), clipKey.keyId],
    ["a slot wrapped for another clip key", null, "AAAAAAAAAAAAAAAAAAAAAA=="],
  ])("opens no slot with %s", async (_, otherSecret, keyId) => {
    const { secret, link } = await links.newLink("read", linked);
    await expect(
      links.readKeyOf(
        { secret: otherSecret ?? secret, encrypted: true },
        { keyId, readSlot: link.readSlot },
      ),
    ).rejects.toMatchObject({ name: "OperationError" });
  });
});
