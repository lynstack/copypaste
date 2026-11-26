import { describe, expect, it, vi } from "vitest";
import type { DraftDoc } from "./clip-text.types";
import { DraftSealer } from "./draft-sealer";
import * as sealedCopy from "./sealed-copy";
import type { SealedDraft } from "./unsaved-draft";
import type { ClipSession } from "../session/clip-session";

const LOCK = { kind: "passphrase", salt: "saltsaltsaltsalt", kdfIterations: 600_000 } as const;
const docOf = (text: string) => ({ text }) as DraftDoc;

/** A session holding a key, whose doc is `doc()`. */
async function sealerOver(doc: () => DraftDoc) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const draftKey = { key, lock: LOCK };
  const session = { state: { encryption: { draftKey } } } as unknown as ClipSession;
  const sealed = vi.fn();
  return { sealer: new DraftSealer(session, { doc, sealed }), sealed };
}

describe("DraftSealer", () => {
  it("keeps the newer seal when an older one ends after it", async () => {
    let finishFirst!: (draft: SealedDraft) => void;
    const first = new Promise<SealedDraft>((resolve) => (finishFirst = resolve));
    const second: SealedDraft = { lock: LOCK, sealed: "second" };
    vi.spyOn(sealedCopy, "sealItem").mockReturnValueOnce(first).mockResolvedValueOnce(second);
    let text = "older words";
    const { sealer, sealed } = await sealerOver(() => docOf(text));

    const older = sealer.now();
    text = "newer words";
    await sealer.now();
    finishFirst({ lock: LOCK, sealed: "first" });
    await older;

    expect(sealer.draft).toBe(second);
    expect(sealed).toHaveBeenCalledOnce();
  });

  it("drops a seal that ends after the sealer forgot", async () => {
    let finish!: (draft: SealedDraft) => void;
    const pending = new Promise<SealedDraft>((resolve) => (finish = resolve));
    vi.spyOn(sealedCopy, "sealItem").mockReturnValueOnce(pending);
    const { sealer, sealed } = await sealerOver(() => docOf("saved words"));

    const sealing = sealer.now();
    sealer.forget();
    finish({ lock: LOCK, sealed: "stale" });
    await sealing;

    expect(sealer.draft).toBeNull();
    expect(sealed).not.toHaveBeenCalled();
  });

  it("keeps the seal before when sealing again fails", async () => {
    const first: SealedDraft = { lock: LOCK, sealed: "first" };
    vi.spyOn(sealedCopy, "sealItem")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new DOMException("Refused", "OperationError"));
    const { sealer, sealed } = await sealerOver(() => docOf("words"));
    await sealer.now();
    await sealer.now();
    expect(sealer.draft).toBe(first);
    expect(sealed).toHaveBeenCalledOnce();
  });
});
