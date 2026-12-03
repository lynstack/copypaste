import "../../test/mock-clip-modules";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KDF_ITERATIONS } from "#/shared/config";
import type { HeldKey } from "#/shared/crypto";
import { LockedDrafts } from "./locked-drafts";
import { sealItem } from "./sealed-copy";
import { contentKeyOf, heldKeyOf } from "../../test/fake-crypto";
import { linkSlotOf, passphraseSlotOf } from "../../test/fake-keys";
import { resetWorld, world } from "../../test/fake-world";
import type { ClipSession } from "../session/clip-session";

const KEY_ID = "keyidkeyidkeyid0";
const PASSPHRASE = "correct horse";
const SECRET = "AbC_-9xyzXYZ0123456789";

/** A key's lock as a draft keeps it: its id and a copy of its slots. */
const passphraseLock = (keyId = KEY_ID) => ({
  keyId,
  slots: [passphraseSlotOf(keyId, PASSPHRASE, KDF_ITERATIONS)],
});
const linkLock = (keyId = KEY_ID, secret = SECRET) => ({
  keyId,
  slots: [linkSlotOf(keyId, secret)],
});

/**
 * Drafts held as an earlier load kept them, whose text `offer` receives, on a clip shown under
 * `held` (none by default); `setLockedDraft` hears whether the banner asking for a passphrase
 * shows.
 */
function heldDrafts(held: HeldKey | null = null) {
  const setLockedDraft = vi.fn();
  const session = {
    slug: "my-clip",
    state: {
      clip: null,
      key: held?.key ?? null,
      keyId: held?.keyId ?? null,
      heldKey: held,
      phase: { kind: "ready" },
      setLockedDraft,
    },
  } as unknown as ClipSession;
  const offer = vi.fn();
  const drafts = new LockedDrafts(session, { offer, restoreDoc: vi.fn(), changed: () => {} });
  return { drafts, offer, setLockedDraft };
}

beforeEach(resetWorld);

describe("LockedDrafts", () => {
  it("opens the key's passphrase slot once for drafts sealed under one key", async () => {
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "first" }));
    drafts.add(await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "second" }));

    await expect(drafts.unlock(PASSPHRASE)).resolves.toBe(true);

    expect(world.derivedWith).toEqual([KDF_ITERATIONS]);
    expect(offer.mock.calls.map(([text]) => text)).toEqual(["first", "second"]);
  });

  it("opens nothing under a wrong passphrase, keeping the drafts", async () => {
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "kept" }));

    await expect(drafts.unlock("wrong horse")).resolves.toBe(false);
    expect(offer).not.toHaveBeenCalled();
    expect(drafts.drafts).toHaveLength(1);
  });

  it("opens nothing, keeping the drafts, where deriving the slot's key fails", async () => {
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "kept" }));
    world.deriveFails = true;

    await expect(drafts.unlock(PASSPHRASE)).resolves.toBe(false);
    expect(offer).not.toHaveBeenCalled();
    expect(drafts.drafts).toHaveLength(1);
  });

  it("opens no draft under a key only links open with a passphrase, deriving nothing", async () => {
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(contentKeyOf(KEY_ID), linkLock(), { words: "linked" }));

    await expect(drafts.unlock(PASSPHRASE)).resolves.toBe(false);

    expect(world.derivedWith).toEqual([]);
    expect(offer).not.toHaveBeenCalled();
  });

  it.each([
    ["a key with a passphrase slot, which its passphrase opens", true, passphraseLock()],
    ["a key only links open, which no passphrase opens", false, linkLock()],
  ])("asks for the passphrase of a draft under %s: %s", async (_case, asks, lock) => {
    const { drafts, setLockedDraft } = heldDrafts();
    drafts.add(await sealItem(contentKeyOf(KEY_ID), lock, { words: "kept" }));
    drafts.settle();
    await drafts.openWithClipKey();
    expect(setLockedDraft).toHaveBeenLastCalledWith(asks);
  });

  it("offers a draft of the key before through the slot the session's key kept", async () => {
    // The clip's key changed elsewhere since, keeping its passphrase's slot.
    const held = heldKeyOf("keyid2keyid2key2", PASSPHRASE);
    const { drafts, offer } = heldDrafts(held);
    drafts.add(await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "earlier" }));
    drafts.add(await sealItem(contentKeyOf(KEY_ID), linkLock(), { words: "a link's" }));
    drafts.settle();

    await drafts.openWithClipKey();

    expect(offer.mock.calls.map(([text]) => text)).toEqual(["earlier"]);
    expect(drafts.drafts).toHaveLength(1);
    expect(world.derivedWith).toEqual([]);
  });

  describe("with the secret a link carries", () => {
    it("offers the words of each draft under a key its secret opens, the others still held", async () => {
      const { drafts, offer } = heldDrafts();
      const other = "Other_secret_012345678";
      drafts.add(await sealItem(contentKeyOf(KEY_ID), linkLock(), { words: "opened" }));
      drafts.add(
        await sealItem(contentKeyOf("keyid3keyid3key3"), linkLock("keyid3keyid3key3", other), {
          words: "another secret's",
        }),
      );
      drafts.add(
        await sealItem(contentKeyOf(KEY_ID), passphraseLock(), { words: "a passphrase's" }),
      );

      await expect(drafts.offerOpenedByLink(SECRET)).resolves.toBe(true);

      expect(offer.mock.calls.map(([text]) => text)).toEqual(["opened"]);
      expect(drafts.drafts).toHaveLength(2);
    });

    it("offers nothing for a secret cut short", async () => {
      const { drafts, offer } = heldDrafts();
      drafts.add(await sealItem(contentKeyOf(KEY_ID), linkLock(), { words: "kept" }));

      await expect(drafts.offerOpenedByLink(SECRET.slice(0, 10))).resolves.toBe(false);
      expect(offer).not.toHaveBeenCalled();
      expect(drafts.drafts).toHaveLength(1);
    });
  });
});
