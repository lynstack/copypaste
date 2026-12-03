import * as clipKeysModule from "@copypaste/crypto/clip-keys";
import * as entryKeysModule from "@copypaste/crypto/entry-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { SendEntryRequest } from "@copypaste/protocol/api";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { createClipKeys } from "./clip-key.ts";
import { createEntryKeys, EntryKeyUnknown } from "./entry-keys.ts";
import { createLinkKeys } from "./link-keys.ts";

const keyCipher = { ...clipKeysModule, ...entryKeysModule, newLinkSecret };
const keys = createClipKeys(keyCipher);
const links = createLinkKeys(keyCipher);
const unwrapEntryPrivateKey = vi.fn(entryKeysModule.unwrapEntryPrivateKey);
const entries = createEntryKeys({ ...entryKeysModule, unwrapEntryPrivateKey });

/** An encrypted clip with a write-only link: its key, its entry key, what its holder is told. */
async function keyedClip() {
  const clipKey = await keys.newClipKey();
  const made = await keys.newEntryKey(clipKey);
  const under = { clipKey, entryPublicKey: made.publicKey };
  const { link, ...held } = await links.newLink("write", under);
  const entryKey = { keyId: clipKey.keyId, ...made };
  const inbox = {
    keyId: clipKey.keyId,
    entryPublicKey: made.publicKey,
    entryKeyMac: link.entryKeyMac,
  };
  return { clipKey, entryKey, held, inbox };
}

type Keyed = Awaited<ReturnType<typeof keyedClip>>;

const PLAIN_INBOX = { keyId: null, entryPublicKey: null, entryKeyMac: null };
/** A write-only link as an unencrypted clip's holder holds it. */
const plainLink = () => ({ secret: newLinkSecret(), encrypted: false });

describe("sealerOf", () => {
  it("checks the clip once, then seals each text for it", async () => {
    const { clipKey, entryKey, held, inbox } = await keyedClip();
    const seal = await entries.sealerOf(held, inbox);
    const open = entries.openerOf(clipKey, entryKey, [held.secret]);
    expect(await open({ seq: 1, ...(await seal("one")) })).toBe("one");
    expect(await open({ seq: 2, ...(await seal("two")) })).toBe("two");
  });

  it("refuses a clip that isn't the link's before any text is given", async () => {
    const { held } = await keyedClip();
    await expect(entries.sealerOf(held, PLAIN_INBOX)).rejects.toBeInstanceOf(EntryKeyUnknown);
  });
});

describe("entryFor", () => {
  it("sends an entry to an unencrypted clip as written", async () => {
    const body = await entries.entryFor(plainLink(), PLAIN_INBOX, "sent in");
    expect(body).toEqual({ keyId: null, entry: "sent in" });
    expect(v.is(SendEntryRequest, body)).toBe(true);
  });

  it("seals an entry to an encrypted clip's entry key, which the clip's key opens", async () => {
    const { clipKey, entryKey, held, inbox } = await keyedClip();
    const body = await entries.entryFor(held, inbox, "sent in");
    expect(v.is(SendEntryRequest, body)).toBe(true);
    expect(body.keyId).toBe(clipKey.keyId);
    expect(body.entry).not.toContain("sent in");
    const open = entries.openerOf(clipKey, entryKey, [held.secret]);
    expect(await open({ seq: 1, ...body })).toBe("sent in");
  });

  it.each([
    ["another entry public key than the link's giver named", "entryPublicKey"],
    ["another clip key's id", "keyId"],
  ] as const)("seals nothing to %s", async (_, swapped) => {
    const { held, inbox } = await keyedClip();
    const other = await keyedClip();
    const forged = { ...inbox, [swapped]: other.inbox[swapped] };
    await expect(entries.entryFor(held, forged, "sent in")).rejects.toBeInstanceOf(EntryKeyUnknown);
  });

  it.each([
    ["no entry public key", { entryPublicKey: null }],
    ["no code of the link's", { entryKeyMac: null }],
  ])("seals nothing for an encrypted clip naming %s", async (_, missing) => {
    const { held, inbox } = await keyedClip();
    await expect(entries.entryFor(held, { ...inbox, ...missing }, "x")).rejects.toMatchObject({
      name: "EntryKeyUnknown",
      message: "The clip's entry key is not the one this link was given for",
    });
  });

  it("seals nothing under another link's secret", async () => {
    const { inbox } = await keyedClip();
    const another = { secret: newLinkSecret(), encrypted: true };
    await expect(entries.entryFor(another, inbox, "x")).rejects.toBeInstanceOf(EntryKeyUnknown);
  });

  // A server saying an encrypted clip is not would be sent the text as written.
  it("sends nothing as written by a link that says its clip is encrypted", async () => {
    const { held } = await keyedClip();
    await expect(entries.entryFor(held, PLAIN_INBOX, "x")).rejects.toBeInstanceOf(EntryKeyUnknown);
  });

  it("seals nothing by a link that says its clip is not encrypted", async () => {
    const { held, inbox } = await keyedClip();
    await expect(
      entries.entryFor({ ...held, encrypted: false }, inbox, "x"),
    ).rejects.toBeInstanceOf(EntryKeyUnknown);
  });
});

describe("openerOf", () => {
  it("gives an entry sent as written its own text, holding no key", async () => {
    const open = entries.openerOf(null, null, []);
    expect(await open({ seq: 1, keyId: null, entry: "as written" })).toBe("as written");
  });

  it("opens an encrypted clip's entries, unwrapping its entry private key once", async () => {
    const { clipKey, entryKey, held, inbox } = await keyedClip();
    const [one, two] = await Promise.all([
      entries.entryFor(held, inbox, "one"),
      entries.entryFor(held, inbox, "two"),
    ]);
    unwrapEntryPrivateKey.mockClear();
    const open = entries.openerOf(clipKey, entryKey, [held.secret]);
    expect(await Promise.all([open({ seq: 1, ...one }), open({ seq: 2, ...two })])).toEqual([
      "one",
      "two",
    ]);
    // One as written beside them is no holder's: an encrypted clip's link sends sealed alone.
    expect(await open({ seq: 3, keyId: null, entry: "three" })).toBeNull();
    expect(unwrapEntryPrivateKey).toHaveBeenCalledTimes(1);
  });

  it("opens nothing of a sealed entry without the clip's key, or under another clip's", async () => {
    const { clipKey, entryKey, held, inbox } = await keyedClip();
    const other = await keyedClip();
    const sealed = { seq: 1, ...(await entries.entryFor(held, inbox, "sent in")) };
    const senders = [held.secret];
    // Every other condition met, it opens: each line below fails on the one it changes.
    expect(await entries.openerOf(clipKey, entryKey, senders)(sealed)).toBe("sent in");
    expect(await entries.openerOf(null, entryKey, senders)(sealed)).toBeNull();
    expect(await entries.openerOf(other.clipKey, entryKey, senders)(sealed)).toBeNull();
    expect(await entries.openerOf(clipKey, null, senders)(sealed)).toBeNull();
    expect(await entries.openerOf(clipKey, other.entryKey, senders)(sealed)).toBeNull();
    // The other clip's key id named for this clip's pair: its private key doesn't unwrap.
    const renamed = { ...entryKey, keyId: other.clipKey.keyId };
    expect(await entries.openerOf(other.clipKey, renamed, senders)(sealed)).toBeNull();
  });

  // The entry public key seals for anyone who has it, the server among them: an entry opens
  // only with the secret of a link the clip holds.
  it("opens a sealed entry only as one a link the clip holds sent", async () => {
    const { clipKey, entryKey, held, inbox } = await keyedClip();
    const sealed = { seq: 1, ...(await entries.entryFor(held, inbox, "sent in")) };
    const { keyId, publicKey } = entryKey;
    const forged = {
      seq: 2,
      keyId,
      entry: await entryKeysModule.sealEntry(publicKey, "forged", keyId, newLinkSecret()),
    };
    // No link held, as once the one that sent it is turned off; another link's alone.
    expect(await entries.openerOf(clipKey, entryKey, [])(sealed)).toBeNull();
    expect(await entries.openerOf(clipKey, entryKey, [newLinkSecret()])(sealed)).toBeNull();
    // Its own among several: whichever of the clip's links sent it.
    const open = entries.openerOf(clipKey, entryKey, [newLinkSecret(), held.secret]);
    expect(await open(sealed)).toBe("sent in");
    expect(await open(forged)).toBeNull();
  });

  it("opens nothing of what isn't an entry, as a sender may send anything", async () => {
    const { clipKey, entryKey, held } = await keyedClip();
    const open = entries.openerOf(clipKey, entryKey, [held.secret]);
    expect(await open({ seq: 1, keyId: clipKey.keyId, entry: "QUJD" })).toBeNull();
    // Sealed for a key the clip had before: no key of its own opens it.
    expect(await open({ seq: 2, keyId: "AAAAAAAAAAAAAAAAAAAAAA==", entry: "QUJD" })).toBeNull();
  });
});

describe("ownPublicKey", () => {
  it("is the entry public key whose private key unwraps beside it under the clip's key", async () => {
    const { clipKey, entryKey } = await keyedClip();
    expect(await entries.ownPublicKey(clipKey, entryKey)).toBe(entryKey.publicKey);
  });

  it("refuses a public key a server put in place of the clip's, keeping the wrapped private key", async () => {
    const { clipKey, entryKey } = await keyedClip();
    const other = await keyedClip();
    const swapped = { ...entryKey, publicKey: other.entryKey.publicKey };
    await expect(entries.ownPublicKey(clipKey, swapped)).rejects.toBeInstanceOf(EntryKeyUnknown);
  });

  it.each([
    ["no entry key", () => null],
    ["another clip key's pair, named as this one's", (other: Keyed) => other.entryKey],
  ])("refuses %s", async (_, given) => {
    const { clipKey } = await keyedClip();
    const other = await keyedClip();
    const entryKey = given(other);
    const named = entryKey && { ...entryKey, keyId: clipKey.keyId };
    await expect(entries.ownPublicKey(clipKey, named)).rejects.toBeInstanceOf(EntryKeyUnknown);
  });

  it("refuses a pair named for another clip key than the one held", async () => {
    const { clipKey } = await keyedClip();
    const other = await keyedClip();
    await expect(entries.ownPublicKey(clipKey, other.entryKey)).rejects.toBeInstanceOf(
      EntryKeyUnknown,
    );
  });
});
