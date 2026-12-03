import { uploadedFiles } from "@copypaste/db/rows";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { toFile, toLocked, toMeta, toPayload, toSealed } from "./clip-payloads.ts";
import { channelMark } from "./live-sync/channel-topics.ts";
import { clipRow, fileRow, IN_SLOTS, SHOWN_FILE } from "./test/clip-fixtures.ts";
import { withoutText } from "./test/clip-read-shapes.ts";

const READ_LINK = {
  link_id: "66666666-6666-4666-8666-000000000001",
  kind: "read" as const,
  secret: "AbC_-9xyzXYZ0123456789",
  key_id: null,
};

describe("payloads", () => {
  it("maps a row to the public payload", () => {
    const row = clipRow({
      crdt_state: "c3RhdGU=",
      burn_version: 2,
      expiry_version: 3,
      clip_updates: [
        { seq: 2, crdt_update: "b25l" },
        { seq: 3, crdt_update: "dHdv" },
      ],
      clip_links: [READ_LINK],
    });
    expect(toPayload(row, [], true)).toEqual({
      slug: "my-clip",
      content: "hello",
      state: "c3RhdGU=",
      updates: ["b25l", "dHdv"],
      encrypted: false,
      keyId: null,
      pendingEntries: 0,
      keySlots: [],
      burnAfterRead: false,
      version: 1,
      burnVersion: 2,
      expiryVersion: 3,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      expiresAt: row.expires_at,
      keptDays: null,
      isOwner: true,
      files: [],
      channel: channelMark(row),
      links: [{ linkId: READ_LINK.link_id, kind: "read" }],
    });
    expect(channelMark(row)).not.toBe(channelMark({ ...row, clip_links: [] }));
  });

  it("names the channels a clip without its text is on, its read links included", () => {
    const row = clipRow({ clip_links: [READ_LINK] });
    expect(toMeta(withoutText(row), [], false).channel).toBe(channelMark(row));
    expect(channelMark(row)).not.toBe(channelMark({ ...row, clip_links: [] }));
  });

  it.each([
    ["the whole clip", (c: ReturnType<typeof clipRow>) => toPayload(c, [], true).expiresAt],
    [
      "the clip without its text",
      (c: ReturnType<typeof clipRow>) => toMeta(withoutText(c), [], true).expiresAt,
    ],
    ["a sealed clip", (c: ReturnType<typeof clipRow>) => toSealed(withoutText(c)).expiresAt],
  ])("shows %s kept while in use as having no expiry, whose time moves with use", (_c, shown) => {
    const expires_at = "2026-01-08T00:00:00.000Z";
    expect(shown(clipRow({ kept_while_used: true, expires_at }))).toBeNull();
    expect(shown(clipRow({ kept_while_used: false, expires_at }))).toBe(expires_at);
  });

  it.each([
    ["the whole clip", (c: ReturnType<typeof clipRow>) => toPayload(c, [], true).keptDays],
    [
      "the clip without its text",
      (c: ReturnType<typeof clipRow>) => toMeta(withoutText(c), [], true).keptDays,
    ],
  ])("tells %s the days it is kept while in use, none with a fixed expiry", (_c, kept) => {
    expect(kept(clipRow({ kept_while_used: true, kept_days: 30 }))).toBe(30);
    expect(kept(clipRow({ kept_while_used: false, kept_days: null }))).toBeNull();
  });

  it.each([
    ["the whole clip", (c: ReturnType<typeof clipRow>) => toPayload(c, [], true)],
    [
      "the clip without its text",
      (c: ReturnType<typeof clipRow>) => toMeta(withoutText(c), [], true),
    ],
  ])("gives %s, encrypted, its slots, as a device sent them", (_c, shown) => {
    expect(shown(clipRow(IN_SLOTS))).toMatchObject({
      encrypted: true,
      keyId: SAVE_CASE.keyId,
      keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
    });
  });

  it("gives a file its key wrapped under the clip's, none for a file of another clip", () => {
    const wrapped = fileRow({ key_id: SAVE_CASE.keyId, wrapped_key: SAVE_CASE.wrappedKey });
    expect(toFile(defined(uploadedFiles({ clip_files: [wrapped] })[0]))).toEqual({
      ...SHOWN_FILE,
      wrappedKey: SAVE_CASE.wrappedKey,
    });
    expect(toFile(defined(uploadedFiles({ clip_files: [fileRow()] })[0]))).toEqual(SHOWN_FILE);
  });

  it("keeps the text's state out of a sealed clip", () => {
    expect(toSealed(clipRow({ crdt_state: "c3RhdGU=" }))).not.toHaveProperty("state");
  });

  it("never exposes the owner token hash", () => {
    const c = clipRow({ owner_token_hash: "f".repeat(64) });
    expect(JSON.stringify(toPayload(c, [], false))).not.toContain(c.owner_token_hash);
    expect(JSON.stringify(toSealed(c))).not.toContain(c.owner_token_hash);
  });

  it("never exposes the hash of the key's write proof", () => {
    const c = clipRow(IN_SLOTS);
    expect(JSON.stringify(toPayload(c, [], false))).not.toContain(IN_SLOTS.write_proof_hash);
    expect(JSON.stringify(toMeta(withoutText(c), [], false))).not.toContain(
      IN_SLOTS.write_proof_hash,
    );
  });

  it("seals burn-after-read clips without their content", () => {
    const row = clipRow({ burn_after_read: true, content: "top secret" });
    expect(toSealed(row)).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: false,
      createdAt: row.created_at,
      version: row.version,
      expiresAt: row.expires_at,
      keyId: null,
    });
  });
});

describe("toSealed", () => {
  it("shows a plain sealed clip with no key", () => {
    expect(toSealed(withoutText(clipRow({ burn_after_read: true })))).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: false,
      createdAt: clipRow().created_at,
      version: clipRow().version,
      expiresAt: clipRow().expires_at,
      keyId: null,
    });
  });

  it("shows an encrypted one with its key id and slots, which tell a key opens it", () => {
    const sealed = toSealed(withoutText(clipRow({ burn_after_read: true, ...IN_SLOTS })));
    expect(sealed).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: true,
      createdAt: clipRow().created_at,
      version: clipRow().version,
      expiresAt: clipRow().expires_at,
      keyId: SAVE_CASE.keyId,
      keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
    });
    expect(JSON.stringify(sealed)).not.toContain(IN_SLOTS.write_proof_hash);
  });

  it("refuses to show an encrypted clip as having no key id", () => {
    const row = clipRow({ burn_after_read: true, ...IN_SLOTS, key_id: null });
    expect(() => toSealed(withoutText(row))).toThrow("An encrypted clip has no key id");
  });
});

describe("toLocked", () => {
  it.each([false, true])(
    "shows its key id and slots, which clip at which version, and nothing of burning (%s)",
    (burns) => {
      const row = withoutText(clipRow({ ...IN_SLOTS, burn_after_read: burns }));
      const locked = toLocked({ ...row, key_id: SAVE_CASE.keyId });
      expect(locked).toEqual({
        slug: "my-clip",
        locked: true,
        createdAt: clipRow().created_at,
        version: clipRow().version,
        expiresAt: clipRow().expires_at,
        keyId: SAVE_CASE.keyId,
        keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
      });
      expect(JSON.stringify(locked)).not.toContain(IN_SLOTS.write_proof_hash);
    },
  );
});
