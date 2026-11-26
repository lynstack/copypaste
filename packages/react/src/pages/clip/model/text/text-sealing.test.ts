import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SITE_LIMITS, MAX_CRDT_STATE_BYTES, MAX_SNAPSHOT_BYTES } from "#/shared/config";
import { fromBase64 } from "#/shared/lib";
import type { TextToSave } from "./clip-text.types";
import { EncryptionPending, TextNotShown } from "./save-errors";
import { sealForClip } from "./text-sealing";
import { sealedClipFixture } from "../../test/fake-world";
import { clipInTab } from "../session/clip-in-tab";
import { ClipState } from "../session/clip-state";
import { sealedPhase } from "../session/sealed-phase";

const SLUG = "my-clip";

// Every test's page shares the tab's record of the clip (`clipInTab`): each leaves it as it
// found it, so no encryption, write or words of one reach the next.
afterEach(() => {
  const inTab = clipInTab(SLUG);
  expect(inTab.turningEncryptionOn, "encryption still turning on").toBe(false);
  expect(inTab.outbox.pending).toEqual([]);
  expect(inTab.waitingWords).toBeNull();
  expect(inTab.lastEncryption).toBeNull();
});

/** A page of a clip not created yet, shown to type in. */
function newState() {
  const state = new ClipState(SLUG);
  state.setPhase({ kind: "new" });
  return state;
}
const seal = (sent: TextToSave) => sealForClip(newState(), sent);

const toSave = (text: string, stateBytes: number, snapshotBytes = 3): TextToSave => ({
  text,
  state: new Uint8Array(stateBytes).fill(7),
  vector: new Uint8Array(3),
  snapshot: new Uint8Array(snapshotBytes).fill(1),
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  generation: 0,
});

describe("sealForClip", () => {
  it("sends the text with its state and snapshot, as base64", async () => {
    const sealed = await seal(toSave("hello", 10));
    expect(sealed).toMatchObject({ content: "hello", encrypted: false, expectSalt: null });
    expect(fromBase64(sealed.state ?? "")).toEqual(new Uint8Array(10).fill(7));
    expect(fromBase64(sealed.snapshot ?? "")).toEqual(new Uint8Array(3).fill(1));
  });

  it("sends the text alone when its state is past the cap", async () => {
    const sealed = await seal(toSave("hello", MAX_CRDT_STATE_BYTES + 1));
    expect(sealed.content).toBe("hello");
    expect(sealed).not.toHaveProperty("state");
    expect(sealed).not.toHaveProperty("snapshot");
    const atCap = await seal(toSave("hello", MAX_CRDT_STATE_BYTES));
    expect(fromBase64(atCap.state ?? "")).toEqual(new Uint8Array(MAX_CRDT_STATE_BYTES).fill(7));
  });

  it("leaves out a snapshot past its cap, keeping the state", async () => {
    const sealed = await seal(toSave("hello", 10, MAX_SNAPSHOT_BYTES));
    expect(fromBase64(sealed.state ?? "")).toEqual(new Uint8Array(10).fill(7));
    expect(sealed).not.toHaveProperty("snapshot");
  });

  it("sends nothing for a clip whose text the page no longer shows, as one sealed for it", async () => {
    const sealedFor = new ClipState(SLUG);
    sealedFor.setPhase(sealedPhase(sealedClipFixture(), false));
    await expect(sealForClip(sealedFor, toSave("hello", 10))).rejects.toBeInstanceOf(TextNotShown);
  });

  it("sends nothing in plain while encryption is being turned on", async () => {
    const state = newState();
    let encrypted!: () => void;
    const encrypting = state.encryption.whileEncrypting(
      () => new Promise<void>((r) => (encrypted = r)),
    );
    await expect(sealForClip(state, toSave("hello", 10))).rejects.toBeInstanceOf(EncryptionPending);
    encrypted();
    await encrypting;
    expect((await sealForClip(state, toSave("hello", 10))).content).toBe("hello");
  });

  it("sends the text alone when JSON's escapes would take the body past the server's limit", async () => {
    // The default text limit, 6 bytes each once escaped: past the body with the state beside it.
    const controls = "\u0001".repeat(DEFAULT_SITE_LIMITS.maxTextBytes);
    const sealed = await seal(toSave(controls, MAX_CRDT_STATE_BYTES));
    expect(sealed.content).toBe(controls);
    expect(sealed).not.toHaveProperty("state");
  });
});
