// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { tabKeys } from "#/shared/crypto";
import { verbatim } from "#/shared/i18n";
import { ClipSession } from "./clip-session";
import { clipFixture, heldOf } from "../../test/fake-world";
import { rescue } from "../text/rescued";
import { sealForClip } from "../text/text-sealing";

describe("ClipSession, once another session of the tab encrypted the clip", () => {
  const encrypted = async () => ({
    key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]),
    keyId: "keyidkeyidkeyid0",
  });
  /**
   * The encryption a session in this tab gave the clip made at `createdAt` under `key`, at
   * version 2.
   */
  const committedOn = (key: CryptoKey, keyId: string, createdAt: string | null) => ({
    held: heldOf(key, keyId),
    createdAt,
    version: 2,
  });

  afterEach(() => tabKeys().forget("my-clip", "keyidkeyidkeyid0"));

  /** A session in this tab other than `session` encrypted the clip under `key`, as `committed`. */
  function encryptedInTab(
    session: ClipSession,
    key: CryptoKey,
    committed: ReturnType<typeof committedOn>,
  ) {
    session.inTab.encryptedHere(key, committed);
    session.adoptTabEncryption(key, committed);
  }

  /** Resolves once the work queued in `session` so far has run. */
  const settled = (session: ClipSession) => session.state.serialize(async () => {});

  /** A session showing the clip made at `createdAt`, which loads nothing from the network. */
  function sessionOn(createdAt: string | null) {
    const session = new ClipSession("my-clip", () => {});
    const reload = vi.spyOn(session.loader, "reload").mockResolvedValue(undefined);
    if (createdAt) session.state.takeWholeClip(clipFixture({ createdAt }));
    session.state.setPhase({ kind: createdAt ? "ready" : "new" });
    return { session, reload };
  }

  it("takes its key, seals the words it holds under it and catches up", async () => {
    const { key, keyId } = await encrypted();
    const { session, reload } = sessionOn("2026-01-01T00:00:00.000Z");
    const words = rescue("held words", verbatim("r"), "plain");
    session.state.setRescued(words);
    encryptedInTab(session, key, committedOn(key, keyId, "2026-01-01T00:00:00.000Z"));
    await settled(session);
    expect(session.state.key).toBe(key);
    expect(words.pieces[0]?.storedAs).toMatchObject({ filled: expect.anything() });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("saves under its key before the reload shows the clip encrypted", async () => {
    const { key, keyId } = await encrypted();
    const { session } = sessionOn("2026-01-01T00:00:00.000Z");
    session.edit("unsaved words");
    encryptedInTab(session, key, committedOn(key, keyId, "2026-01-01T00:00:00.000Z"));
    await settled(session);
    const sealed = await sealForClip(session.state, session.state.doc.toSave());
    expect(sealed).toMatchObject({ encrypted: true, expectKeyId: keyId });
  });

  it("takes no key for an older clip under the name, but keeps its words only sealed and loads", async () => {
    const { key, keyId } = await encrypted();
    const { session, reload } = sessionOn("2026-01-01T00:00:00.000Z");
    const words = rescue("held words", verbatim("r"), "plain");
    session.state.setRescued(words);
    encryptedInTab(session, key, committedOn(key, keyId, "2026-02-01T00:00:00.000Z"));
    await settled(session);
    expect(words.pieces[0]?.storedAs).not.toBe("plain");
    expect(session.state.key).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("takes nothing once it showed the clip past the version the encryption committed at", async () => {
    const { key, keyId } = await encrypted();
    const { session, reload } = sessionOn("2026-01-01T00:00:00.000Z");
    session.state.patchClip({ version: 3 });
    encryptedInTab(session, key, committedOn(key, keyId, "2026-01-01T00:00:00.000Z"));
    await settled(session);
    expect(session.state.key).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("takes nothing once a create of its own, on its way, made the clip in plain", async () => {
    const { key, keyId } = await encrypted();
    const { session, reload } = sessionOn(null);
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    void session.state.serialize(async () => {
      await answered;
      session.state.takeWholeClip(clipFixture());
    });
    encryptedInTab(session, key, committedOn(key, keyId, null));
    answer();
    await settled(session);
    expect(session.state.key).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("takes no key the tab forgot before its turn in the queue came", async () => {
    const { key, keyId } = await encrypted();
    const { session } = sessionOn("2026-01-01T00:00:00.000Z");
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    void session.state.serialize(() => answered);
    encryptedInTab(session, key, committedOn(key, keyId, "2026-01-01T00:00:00.000Z"));
    // Turned off in another page of the tab meanwhile.
    tabKeys().forget("my-clip", keyId);
    answer();
    await settled(session);
    expect(session.state.key).toBeNull();
  });

  it("does nothing again in the session whose own encryption it was", async () => {
    const { key, keyId } = await encrypted();
    const { session, reload } = sessionOn("2026-01-01T00:00:00.000Z");
    session.state.setKey(heldOf(key, keyId));
    encryptedInTab(session, key, committedOn(key, keyId, "2026-01-01T00:00:00.000Z"));
    await settled(session);
    expect(reload).not.toHaveBeenCalled();
  });
});
