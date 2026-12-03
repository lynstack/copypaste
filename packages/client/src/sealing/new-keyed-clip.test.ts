import { KDF_ITERATIONS } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import * as clipKeysModule from "@copypaste/crypto/clip-keys";
import * as entryKeysModule from "@copypaste/crypto/entry-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { type ClipPayload, SaveClipRequest } from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { createClipKeys, type SlotOpener } from "./clip-key.ts";
import { clipKeyLockOf, keyedClipRequester, lockOfHeld } from "./new-keyed-clip.ts";
import { createSealing } from "./sealing.ts";

// PBKDF2 is slow by design: these tests derive with few iterations, the count asked for told.
const passphraseSlotKeys = vi.fn((passphrase: string, salt: string, _iterations: number) =>
  clipKeysModule.passphraseSlotKeys(passphrase, salt, 1_000),
);
const keys = createClipKeys({
  ...clipKeysModule,
  ...entryKeysModule,
  newLinkSecret,
  passphraseSlotKeys,
});
const sealing = createSealing(cipher);
const newClipRequest = keyedClipRequester(keys, sealing.sealText);

const PLAIN = { text: "hello", passphrase: null, burnAfterRead: false, ttlMinutes: undefined };

describe("keyedClipRequester", () => {
  it("makes a plain create without a passphrase, a link's secret or an opener", async () => {
    const made = await newClipRequest({ ...PLAIN, burnAfterRead: true, ttlMinutes: 60 });
    expect(made.key).toBeNull();
    expect(await made.bodyFor("notes")).toEqual({
      content: "hello",
      encrypted: false,
      burnAfterRead: true,
      ttlMinutes: 60,
      createOnly: true,
    });
  });

  it("sends the key's one entry key pair under every name the create goes under", async () => {
    const made = await newClipRequest({ ...PLAIN, passphrase: "pw" });
    const first = await made.bodyFor("notes");
    expect(defined(first.entryKey)).toEqual((await made.bodyFor("other")).entryKey);
  });

  it("keys it in a passphrase slot for the name it is sent under, at the current count", async () => {
    passphraseSlotKeys.mockClear();
    const made = await newClipRequest({ ...PLAIN, passphrase: "correct horse" });
    const key = defined(made.key ?? undefined);
    const body = await made.bodyFor("notes");
    expect(v.parse(SaveClipRequest, body)).toMatchObject({ createOnly: true });
    expect(body).toMatchObject({
      encrypted: true,
      keyId: key.keyId,
      keyProof: key.proof,
      keySlots: [expect.objectContaining({ kind: "passphrase", kdfIterations: KDF_ITERATIONS })],
    });
    const entryKey = defined(body.entryKey);
    await expect(
      entryKeysModule.unwrapEntryPrivateKey(
        key.key,
        entryKey.wrappedPrivateKey,
        key.keyId,
        entryKey.publicKey,
      ),
    ).resolves.toMatchObject({ type: "private" });
    expect(passphraseSlotKeys.mock.calls.map(([, , n]) => n)).toEqual([KDF_ITERATIONS]);
    const slots = body.keySlots ?? [];
    expect(key.slots).toEqual(slots);
    const opened = await keys.openWithPassphrase("notes", key.keyId, slots, "correct horse");
    expect(opened?.key.proof).toBe(key.proof);
    const stored = { content: body.content ?? "", state: null, updates: [] } as unknown;
    const text = await sealing.openText(stored as ClipPayload, key);
    expect(text.text).toBe("hello");
  });

  it("wraps its slot again for each name it goes under, deriving nothing more", async () => {
    passphraseSlotKeys.mockClear();
    const made = await newClipRequest({ ...PLAIN, passphrase: "correct horse" });
    const key = defined(made.key ?? undefined);
    const [first] = (await made.bodyFor("taken-name")).keySlots ?? [];
    const [second] = (await made.bodyFor("free-name")).keySlots ?? [];
    expect([second?.slotId, second?.salt]).toEqual([first?.slotId, first?.salt]);
    expect(key.slots).toEqual([second]);
    // Bound to its own name: the slot made for the name taken opens nothing under the other.
    const freeSlots = key.slots;
    expect(
      await keys.openWithPassphrase("free-name", key.keyId, freeSlots, "correct horse"),
    ).not.toBeNull();
    expect(
      await keys.openWithPassphrase("taken-name", key.keyId, freeSlots, "correct horse"),
    ).toBeNull();
    expect(passphraseSlotKeys).toHaveBeenCalledTimes(3);
  });

  it("keys it in a link slot of its secret, in place of a passphrase", async () => {
    const secret = newLinkSecret();
    const made = await newClipRequest({ ...PLAIN, passphrase: "unused", linkSecret: secret });
    const key = defined(made.key ?? undefined);
    const slots = (await made.bodyFor("notes")).keySlots ?? [];
    expect(slots.map((s) => s.kind)).toEqual(["link"]);
    expect(made.key?.opener).toMatchObject({ kind: "link", secret });
    expect((await keys.openWithLinkSecret("notes", key.keyId, slots, secret))?.key.keyId).toBe(
      key.keyId,
    );
  });

  it("keys it in a slot the opener given opens, a copy encrypted as its clip was", async () => {
    const source = await keys.newClipKey();
    const { slot, opener } = await keys.newPassphraseSlot("original", source, "correct horse");
    passphraseSlotKeys.mockClear();
    const made = await newClipRequest({ ...PLAIN, opener });
    const key = defined(made.key ?? undefined);
    const slots = (await made.bodyFor("copy")).keySlots ?? [];
    expect(passphraseSlotKeys).not.toHaveBeenCalled();
    expect(key.keyId).not.toBe(source.keyId);
    expect(slots.map((s) => s.salt)).toEqual([slot.salt]);
    expect(await keys.openWithOpeners("copy", key.keyId, slots, [opener])).not.toBeNull();
  });

  it("throws, making nothing, for an opener that can't seal into a slot", async () => {
    const source = await keys.newClipKey();
    const { opener } = await keys.newPassphraseSlot("original", source, "correct horse");
    const kept: SlotOpener = { ...opener, keys: { ...opener.keys, wrap: null } };
    await expect(newClipRequest({ ...PLAIN, opener: kept })).rejects.toThrow(
      "This slot's key opens it, but can't seal into it",
    );
  });
});

describe("clipKeyLockOf", () => {
  it.each([
    ["a plain clip", { encrypted: false, keyId: null }, null],
    [
      "an encrypted clip",
      { encrypted: true, keyId: "k", keySlots: [PASSPHRASE_SLOT, LINK_SLOT] },
      { keyId: "k", slots: [PASSPHRASE_SLOT, LINK_SLOT] },
    ],
    ["one answered without its slots", { encrypted: true, keyId: "k" }, { keyId: "k", slots: [] }],
  ])("names the key of %s", (_, clip, lock) => {
    expect(clipKeyLockOf(clip)).toEqual(lock);
  });

  it("names a held key by its id and slots", () => {
    expect(lockOfHeld({ keyId: "k", slots: [LINK_SLOT] })).toEqual({
      keyId: "k",
      slots: [LINK_SLOT],
    });
  });
});
