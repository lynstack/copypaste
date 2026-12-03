import { KDF_ITERATIONS } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import * as clipKeysModule from "@copypaste/crypto/clip-keys";
import * as entryKeysModule from "@copypaste/crypto/entry-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { EntryKey, KeySlot } from "@copypaste/protocol/api";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { type ClipKey, createClipKeys, type SlotOpener } from "./clip-key.ts";
import { createSealing } from "./sealing.ts";

// PBKDF2 is slow by design: these tests derive with few iterations, but for the test of the count.
const FEW = 1_000;
const passphraseSlotKeys = vi.fn((passphrase: string, salt: string, _iterations: number) =>
  clipKeysModule.passphraseSlotKeys(passphrase, salt, FEW),
);
const keyCipher = { ...clipKeysModule, ...entryKeysModule, newLinkSecret, passphraseSlotKeys };
const keys = createClipKeys(keyCipher);
const sealing = createSealing(cipher);

const SLUG = "notes";

/** Whether `a` and `b` are one clip key: the same id, root secret and proof. */
const sameKey = (a: ClipKey | null | undefined, b: ClipKey) =>
  a?.keyId === b.keyId && a.proof === b.proof && a.root.join() === b.root.join();

describe("a clip key", () => {
  it("derives its content key and write proof from its root secret", async () => {
    const made = await keys.newClipKey();
    const again = await keys.clipKeyOf(made.root, made.keyId);
    expect(again.proof).toBe(await clipKeysModule.writeProof(made.root));
    const sealed = await sealing.sealBytes(made, "doc", Uint8Array.of(1, 2));
    expect(await sealing.openBytes(again, "doc", sealed)).toEqual(Uint8Array.of(1, 2));
  });

  it("is new each time: a new root secret under a new key id", async () => {
    const [a, b] = await Promise.all([keys.newClipKey(), keys.newClipKey()]);
    expect(a.keyId).not.toBe(b.keyId);
    expect(a.proof).not.toBe(b.proof);
  });
});

describe("a passphrase slot", () => {
  it("is made at the current count, as the server takes it", async () => {
    const clipKey = await keys.newClipKey();
    passphraseSlotKeys.mockClear();
    const { slot, opener } = await keys.newPassphraseSlot(SLUG, clipKey, "correct horse");
    expect(v.parse(KeySlot, slot)).toEqual(slot);
    expect(slot).toMatchObject({ kind: "passphrase", kdfIterations: KDF_ITERATIONS });
    expect(passphraseSlotKeys.mock.calls).toEqual([["correct horse", slot.salt, KDF_ITERATIONS]]);
    expect(opener).toMatchObject({ kind: "passphrase", salt: slot.salt });
  });

  it("opens with its passphrase, giving the clip key and the slot it opened", async () => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newPassphraseSlot(SLUG, clipKey, "correct horse");
    const opened = await keys.openWithPassphrase(SLUG, clipKey.keyId, [slot], "correct horse");
    expect(sameKey(opened?.key, clipKey)).toBe(true);
    expect(opened?.slotId).toBe(slot.slotId);
  });

  it.each([
    ["another passphrase", { passphrase: "wrong horse" }],
    ["another clip's name", { slug: "notes-2" }],
    ["another key id", { keyId: "AAAAAAAAAAAAAAAAAAAAAA==" }],
  ])("opens nothing under %s", async (_, other) => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newPassphraseSlot(SLUG, clipKey, "correct horse");
    const asked = { slug: SLUG, keyId: clipKey.keyId, passphrase: "correct horse", ...other };
    expect(
      await keys.openWithPassphrase(asked.slug, asked.keyId, [slot], asked.passphrase),
    ).toBeNull();
  });

  it("opens nothing where the clip has no passphrase slot", async () => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newLinkSlot(SLUG, clipKey);
    expect(await keys.openWithPassphrase(SLUG, clipKey.keyId, [slot], "anything")).toBeNull();
  });
});

describe("a link slot", () => {
  it("keeps its link's secret sealed beside it, which every opener of the clip reads", async () => {
    const clipKey = await keys.newClipKey();
    const secret = newLinkSecret();
    const { slot, opener } = await keys.newLinkSlot(SLUG, clipKey, secret);
    expect(v.parse(KeySlot, slot)).toEqual(slot);
    expect(opener).toMatchObject({ kind: "link", secret, salt: slot.salt });
    expect(await keys.linkSecretOf(clipKey, slot)).toBe(secret);
    expect(await keys.linkSecretOf(await keys.newClipKey(), slot)).toBeNull();
  });

  // A read-only link's holder holds the content key alone: the secret, which opens this slot to
  // the root secret, never opens under it.
  it("seals its secret under the links' secrets key, which the content key isn't", async () => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newLinkSlot(SLUG, clipKey, newLinkSecret());
    expect(await keys.linkSecretOf({ ...clipKey, secrets: clipKey.key }, slot)).toBeNull();
  });

  it("opens with its link's secret, whichever of the clip's link slots it is", async () => {
    const clipKey = await keys.newClipKey();
    const first = await keys.newLinkSlot(SLUG, clipKey);
    const secret = newLinkSecret();
    const second = await keys.newLinkSlot(SLUG, clipKey, secret);
    const slots = [first.slot, second.slot];
    const opened = await keys.openWithLinkSecret(SLUG, clipKey.keyId, slots, secret);
    expect(sameKey(opened?.key, clipKey)).toBe(true);
    expect(opened?.slotId).toBe(second.slot.slotId);
    expect(opened?.opener).toMatchObject({ kind: "link", secret });
  });

  it("passes over the clip's passphrase slot", async () => {
    const clipKey = await keys.newClipKey();
    const pass = await keys.newPassphraseSlot(SLUG, clipKey, "words");
    const secret = newLinkSecret();
    const link = await keys.newLinkSlot(SLUG, clipKey, secret);
    const slots = [pass.slot, link.slot];
    const opened = await keys.openWithLinkSecret(SLUG, clipKey.keyId, slots, secret);
    expect(opened?.slotId).toBe(link.slot.slotId);
  });

  it("opens nothing under another secret", async () => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newLinkSlot(SLUG, clipKey);
    const other = newLinkSecret();
    expect(await keys.openWithLinkSecret(SLUG, clipKey.keyId, [slot], other)).toBeNull();
  });

  it("reads no secret beside a passphrase slot", async () => {
    const clipKey = await keys.newClipKey();
    const { slot } = await keys.newPassphraseSlot(SLUG, clipKey, "words");
    expect(await keys.linkSecretOf(clipKey, slot)).toBeNull();
  });
});

describe("a slot wrapped again under a new clip key", () => {
  it("keeps its id and salt, so the key a device holds for it opens the new clip key", async () => {
    const before = await keys.newClipKey();
    const { slot, opener } = await keys.newPassphraseSlot(SLUG, before, "correct horse");
    const after = await keys.newClipKey();
    const again = await keys.slotFor(SLUG, after, opener, slot.slotId);
    expect([again.slotId, again.salt]).toEqual([slot.slotId, slot.salt]);
    const opened = await keys.openWithOpeners(SLUG, after.keyId, [again], [opener]);
    expect(sameKey(opened?.key, after)).toBe(true);
  });

  it("seals the link's secret again under the new links' secrets key", async () => {
    const before = await keys.newClipKey();
    const { slot, opener } = await keys.newLinkSlot(SLUG, before);
    const after = await keys.newClipKey();
    const again = await keys.slotFor(SLUG, after, opener, slot.slotId);
    expect(await keys.linkSecretOf(after, again)).toBe(opener.kind === "link" && opener.secret);
  });

  it("can't be made by a device that keeps only the key that opens the slot", async () => {
    const before = await keys.newClipKey();
    const { slot, opener } = await keys.newPassphraseSlot(SLUG, before, "correct horse");
    const kept: SlotOpener = { ...opener, keys: { ...opener.keys, wrap: null } };
    await expect(keys.slotFor(SLUG, await keys.newClipKey(), kept, slot.slotId)).rejects.toThrow(
      "This slot's key opens it, but can't seal into it",
    );
    const opened = await keys.openWithOpeners(SLUG, before.keyId, [slot], [kept]);
    expect(sameKey(opened?.key, before)).toBe(true);
  });
});

describe("openWithOpeners", () => {
  it("opens through the slot of the opener's salt, and nothing when none is the clip's", async () => {
    const clipKey = await keys.newClipKey();
    const pass = await keys.newPassphraseSlot(SLUG, clipKey, "words");
    const link = await keys.newLinkSlot(SLUG, clipKey);
    const slots = [pass.slot, link.slot];
    const opened = await keys.openWithOpeners(SLUG, clipKey.keyId, slots, [link.opener]);
    expect(opened?.slotId).toBe(link.slot.slotId);
    const elsewhere = await keys.newLinkSlot(SLUG, await keys.newClipKey());
    expect(await keys.openWithOpeners(SLUG, clipKey.keyId, slots, [elsewhere.opener])).toBeNull();
  });

  it("goes on past an opener whose key no longer opens its slot", async () => {
    const clipKey = await keys.newClipKey();
    const pass = await keys.newPassphraseSlot(SLUG, clipKey, "words");
    const link = await keys.newLinkSlot(SLUG, clipKey);
    const wrongKeys = await clipKeysModule.passphraseSlotKeys("other", pass.slot.salt, FEW);
    const stale: SlotOpener = { ...pass.opener, keys: wrongKeys };
    const slots = [pass.slot, link.slot];
    const opened = await keys.openWithOpeners(SLUG, clipKey.keyId, slots, [stale, link.opener]);
    expect(opened?.slotId).toBe(link.slot.slotId);
  });

  it("opens nothing through a slot of another kind with the same salt", async () => {
    const clipKey = await keys.newClipKey();
    const { slot, opener } = await keys.newPassphraseSlot(SLUG, clipKey, "words");
    const asLink: SlotOpener = { ...opener, kind: "link", secret: newLinkSecret() };
    expect(await keys.openSlot(SLUG, clipKey.keyId, slot, asLink)).toBeNull();
  });
});

describe("a file's own key", () => {
  const meta = { name: "notes.md", mime: "text/markdown" };

  it("seals the file's name and bytes, and opens through the clip key it is wrapped under", async () => {
    const clipKey = await keys.newClipKey();
    const fileKey = await keys.newFileKey(clipKey);
    const sealed = await sealing.sealFile(fileKey, meta, new Blob(["bytes"]));
    expect(sealed.meta).toMatchObject({ keyId: clipKey.keyId, wrappedKey: fileKey.wrapped });
    const opener = await keys.fileKeyOf(clipKey, sealed.meta);
    expect(await sealing.openFileMeta(opener, sealed.meta.name)).toEqual(meta);
    expect(await sealing.openFileMeta(clipKey.key, sealed.meta.name)).toBeNull();
    const stored = new Uint8Array(await sealed.body.arrayBuffer());
    expect(new TextDecoder().decode(await sealing.openFileBytes(opener, stored))).toBe("bytes");
  });

  it("is wrapped again under a new clip key, opening the same file", async () => {
    const before = await keys.newClipKey();
    const fileKey = await keys.newFileKey(before);
    const sealed = await sealing.sealFile(fileKey, meta, new Blob(["bytes"]));
    const after = await keys.newClipKey();
    const wrappedKey = await keys.rewrapFileKey(before, after, sealed.meta);
    const opener = await keys.fileKeyOf(after, { wrappedKey });
    expect(await sealing.openFileMeta(opener, sealed.meta.name)).toEqual(meta);
    await expect(keys.fileKeyOf(before, { wrappedKey })).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("is none for a file sealed under the clip's key", async () => {
    const clipKey = await keys.newClipKey();
    await expect(keys.fileKeyOf(clipKey, { wrappedKey: null })).rejects.toThrow(
      "The file has no key of its own",
    );
    await expect(keys.rewrapFileKey(clipKey, clipKey, { wrappedKey: null })).rejects.toThrow(
      "The file has no key of its own",
    );
  });
});

describe("newEntryKey", () => {
  it("makes a new pair each time, its private key wrapped by the clip's content key", async () => {
    const clipKey = await keys.newClipKey();
    const [first, second] = await Promise.all([
      keys.newEntryKey(clipKey),
      keys.newEntryKey(clipKey),
    ]);
    expect(v.is(EntryKey, first)).toBe(true);
    expect(second.publicKey).not.toBe(first.publicKey);
    const opens = await entryKeysModule.unwrapEntryPrivateKey(
      clipKey.key,
      first.wrappedPrivateKey,
      clipKey.keyId,
      first.publicKey,
    );
    const by = newLinkSecret();
    const sealed = await entryKeysModule.sealEntry(first.publicKey, "sent in", clipKey.keyId, by);
    expect(await entryKeysModule.openEntry(opens, first.publicKey, sealed, clipKey.keyId, by)).toBe(
      "sent in",
    );
  });
});
