import { SAVE_CASE } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { toMeta, toPayload, toSealed } from "./clip-payloads.ts";
import { clipRow, UNDER_LINK, UNDER_PASSPHRASE } from "./test/clip-fixtures.ts";
import { withoutText } from "./test/clip-read-shapes.ts";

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
    });
    expect(toPayload(row, [], true)).toEqual({
      slug: "my-clip",
      content: "hello",
      state: "c3RhdGU=",
      updates: ["b25l", "dHdv"],
      encrypted: false,
      salt: null,
      keyKind: null,
      kdfIterations: null,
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
    });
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

  it("keeps the text's state out of a sealed clip", () => {
    expect(toSealed(clipRow({ crdt_state: "c3RhdGU=" }))).not.toHaveProperty("state");
  });

  it("never exposes the owner token hash", () => {
    const c = clipRow({ owner_token_hash: "f".repeat(64) });
    expect(JSON.stringify(toPayload(c, [], false))).not.toContain(c.owner_token_hash);
    expect(JSON.stringify(toSealed(c))).not.toContain(c.owner_token_hash);
  });

  it("seals burn-after-read clips without their content", () => {
    const row = clipRow({ burn_after_read: true, content: "top secret" });
    expect(toSealed(row)).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: false,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      salt: null,
      keyKind: null,
      kdfIterations: null,
      keyCheck: null,
    });
  });

  it.each([
    ["the whole clip", (c: ReturnType<typeof clipRow>) => toPayload(c, [], true)],
    ["the clip without its text", (c: ReturnType<typeof clipRow>) => toMeta(c, [], true)],
  ])("tells %s how its key is made", (_c, shown) => {
    expect(shown(clipRow(UNDER_PASSPHRASE))).toMatchObject({
      encrypted: true,
      salt: SAVE_CASE.salt,
      keyKind: "passphrase",
      kdfIterations: 600_000,
    });
    expect(shown(clipRow(UNDER_LINK))).toMatchObject({ keyKind: "link", kdfIterations: null });
    expect(shown(clipRow())).toMatchObject({ keyKind: null, kdfIterations: null });
  });
});

describe("toSealed", () => {
  it("shows a plain sealed clip with no key", () => {
    expect(toSealed(withoutText(clipRow({ burn_after_read: true })))).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: false,
      createdAt: clipRow().created_at,
      expiresAt: clipRow().expires_at,
      salt: null,
      keyCheck: null,
      keyKind: null,
      kdfIterations: null,
    });
  });

  it.each([
    ["a passphrase's", UNDER_PASSPHRASE, { keyKind: "passphrase", kdfIterations: 600_000 }],
    ["a link's", UNDER_LINK, { keyKind: "link", kdfIterations: null }],
  ])("shows one under %s key with its salt, key check and kind, to try it on", (_c, key, kind) => {
    const sealed = toSealed(withoutText(clipRow({ burn_after_read: true, ...key })));
    expect(sealed).toEqual({
      slug: "my-clip",
      sealed: true,
      encrypted: true,
      createdAt: clipRow().created_at,
      expiresAt: clipRow().expires_at,
      salt: SAVE_CASE.salt,
      keyCheck: SAVE_CASE.keyCheck,
      ...kind,
    });
  });

  it.each([
    ["no key check", { key_check: null }, "An encrypted clip has no salt, key check or key kind"],
    ["no salt", { salt: null }, "An encrypted clip has no salt, key check or key kind"],
    ["no key kind", { key_kind: null }, "An encrypted clip has no salt, key check or key kind"],
    [
      "a passphrase's key with no count",
      { kdf_iterations: null },
      "A passphrase's key has no iteration count",
    ],
  ])("refuses to show an encrypted clip as having %s", (_c, missing, error) => {
    const row = clipRow({ ...UNDER_PASSPHRASE, ...missing });
    expect(() => toSealed(withoutText(row))).toThrow(error);
  });
});
