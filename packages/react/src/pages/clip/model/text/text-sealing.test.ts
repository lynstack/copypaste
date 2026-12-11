import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "#/shared/api";
import { DEFAULT_SITE_LIMITS, MAX_CRDT_STATE_BYTES, MAX_SNAPSHOT_BYTES } from "#/shared/config";
import { fromBase64 } from "#/shared/lib";
import type { TextToSave } from "./clip-text.types";
import { EncryptionPending, TextNotShown } from "./save-errors";
import { sealForClip, sendWithinStateCap } from "./text-sealing";
import { sealedClipFixture } from "../../test/fake-world";
import { clipInTab } from "../session/clip-in-tab";
import { ClipState } from "../session/clip-state";
import { sealedPhase } from "../session/sealed-phase";

const SLUG = "my-clip";

// Every test's page shares the tab's record of the clip (`clipInTab`): each leaves it as it
// found it, so no encryption, write or text of one reaches the next.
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
    expect(sealed).toMatchObject({ content: "hello", encrypted: false, expectKeyId: null });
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
    sealedFor.setPhase(sealedPhase(sealedClipFixture()));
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

describe("sendWithinStateCap", () => {
  const sealed = {
    content: "hello",
    state: "AQID",
    snapshot: "BAU=",
    expectKeyId: null,
    encrypted: false,
  };
  const alone = { ...sealed, state: undefined, snapshot: undefined };
  const tooLarge = new ApiError(413, "refused", { code: "tooLarge" });

  it("sends the text once with its state when the server takes it", async () => {
    const send = vi.fn(async () => "saved");
    expect(await sendWithinStateCap(sealed, send)).toEqual({ res: "saved", sealed });
    expect(send.mock.calls).toEqual([[sealed]]);
  });

  it("sends it again without its state when refused over a limit, and says it went so", async () => {
    const send = vi.fn<() => Promise<string>>().mockRejectedValueOnce(tooLarge);
    send.mockResolvedValueOnce("saved");
    // Its state left out is what has the doc regrow from the seed every other device takes.
    expect(await sendWithinStateCap(sealed, send)).toEqual({ res: "saved", sealed: alone });
    expect(send.mock.calls).toEqual([[sealed], [alone]]);
  });

  it.each([
    ["text refused with no state to leave out", alone, tooLarge],
    ["any other refusal", sealed, new ApiError(409, "refused", { code: "stale" })],
    ["a response lost", sealed, new ApiError(0, "offline")],
  ])("sends %s no second time", async (_case, sent, err) => {
    const send = vi.fn().mockRejectedValue(err);
    await expect(sendWithinStateCap(sent, send)).rejects.toBe(err);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
