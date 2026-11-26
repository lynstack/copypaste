import { describe, expect, it, vi } from "vitest";
import * as sharedCrypto from "#/shared/crypto";
import { LockedDrafts } from "./locked-drafts";
import { sealItem } from "./sealed-copy";
import type { ClipSession } from "../session/clip-session";

vi.mock("#/shared/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof sharedCrypto>();
  return { ...actual, deriveKey: vi.fn() };
});

const LOCK = { kind: "passphrase", salt: "saltsaltsaltsalt", kdfIterations: 600_000 } as const;

/**
 * Drafts held as an earlier load kept them, whose words `offer` receives, on a clip shown under no
 * key; `setLockedDraft` hears whether the banner asking for a passphrase shows.
 */
function heldDrafts() {
  const setLockedDraft = vi.fn();
  const session = {
    state: { clip: null, key: null, salt: null, phase: { kind: "ready" }, setLockedDraft },
  } as unknown as ClipSession;
  const offer = vi.fn();
  const drafts = new LockedDrafts(session, { offer, restoreDoc: vi.fn(), changed: () => {} });
  return { drafts, offer, setLockedDraft };
}

describe("LockedDrafts", () => {
  it("derives the key once for drafts sealed under one lock", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    vi.mocked(sharedCrypto.deriveKey).mockResolvedValue(key);
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(key, LOCK, { words: "first" }));
    drafts.add(await sealItem(key, LOCK, { words: "second" }));

    await expect(drafts.unlock("correct horse")).resolves.toBe(true);

    expect(sharedCrypto.deriveKey).toHaveBeenCalledOnce();
    expect(offer.mock.calls.map(([text]) => text)).toEqual(["first", "second"]);
  });

  it("opens no draft under a link's key with a passphrase, deriving nothing", async () => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    vi.mocked(sharedCrypto.deriveKey).mockResolvedValue(key);
    const { drafts, offer } = heldDrafts();
    drafts.add(await sealItem(key, { kind: "link", salt: LOCK.salt }, { words: "linked" }));

    await expect(drafts.unlock("correct horse")).resolves.toBe(false);

    expect(sharedCrypto.deriveKey).not.toHaveBeenCalled();
    expect(offer).not.toHaveBeenCalled();
  });

  it.each([
    ["a passphrase's key, which its passphrase opens", true, LOCK],
    ["a link's key, which no passphrase opens", false, { kind: "link", salt: LOCK.salt } as const],
  ])("asks for the passphrase of a draft under %s: %s", async (_case, asks, lock) => {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const { drafts, setLockedDraft } = heldDrafts();
    drafts.add(await sealItem(key, lock, { words: "kept" }));
    drafts.settle();
    await drafts.openWithClipKey();
    expect(setLockedDraft).toHaveBeenLastCalledWith(asks);
  });

  describe("with the secret a link carries", () => {
    const SALT = LOCK.salt;
    it("offers nothing of a draft whose salt storage holds unreadable", async () => {
      const secret = sharedCrypto.newLinkSecret();
      const key = await sharedCrypto.importLinkKey(secret, SALT);
      const { drafts, offer } = heldDrafts();
      drafts.add(await sealItem(key, { kind: "link", salt: "not base64!" }, { words: "kept" }));

      await expect(drafts.offerOpenedByLink(secret)).resolves.toBe(false);
      expect(offer).not.toHaveBeenCalled();
      expect(drafts.drafts).toHaveLength(1);
    });

    it("offers the words of each draft under a link's key it opens, the others still held", async () => {
      const secret = sharedCrypto.newLinkSecret();
      const linkKey = await sharedCrypto.importLinkKey(secret, SALT);
      const otherKey = await sharedCrypto.importLinkKey(sharedCrypto.newLinkSecret(), SALT);
      const { drafts, offer } = heldDrafts();
      const linkLock = { kind: "link", salt: SALT } as const;
      drafts.add(await sealItem(linkKey, linkLock, { words: "opened" }));
      drafts.add(await sealItem(otherKey, linkLock, { words: "another secret's" }));
      drafts.add(await sealItem(linkKey, LOCK, { words: "a passphrase's" }));

      await expect(drafts.offerOpenedByLink(secret)).resolves.toBe(true);

      expect(offer.mock.calls.map(([text]) => text)).toEqual(["opened"]);
      expect(drafts.drafts).toHaveLength(2);
    });
  });
});
