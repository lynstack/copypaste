import { KDF_ITERATIONS, MAX_LINK_SLOTS, SEALED_LINK_SECRET_LENGTH } from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { KeySlot, KeySlots } from "./key-slots.ts";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "../../cases/index.ts";

const problem = (schema: v.GenericSchema, value: unknown) =>
  v.safeParse(schema, value, { abortEarly: true }).issues?.[0]?.message ?? null;

/** A link's slot of its own id, so several fit one list. */
const linkSlot = (i: number) => ({
  ...LINK_SLOT,
  slotId: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
});

describe("KeySlot", () => {
  it.each([PASSPHRASE_SLOT, LINK_SLOT])("takes a $kind slot whole", (slot) => {
    expect(v.parse(KeySlot, slot)).toStrictEqual(slot);
  });

  const WRAPPED = `wrappedRoot must be ${SAVE_CASE.wrappedKey.length} characters of base64`;
  const SEALED = `sealedSecret must be ${SEALED_LINK_SECRET_LENGTH} characters of base64`;
  // [case, slot, the first problem it names]
  it.each([
    [
      "a slot id in upper case",
      { ...PASSPHRASE_SLOT, slotId: PASSPHRASE_SLOT.slotId.toUpperCase() },
      "slotId must be a UUID",
    ],
    [
      "a salt of 15 bytes",
      { ...PASSPHRASE_SLOT, salt: `${"A".repeat(20)}=` },
      "salt must be 16 bytes of base64",
    ],
    [
      "a salt without its padding",
      { ...PASSPHRASE_SLOT, salt: "A".repeat(22) },
      "salt must be 16 bytes of base64",
    ],
    [
      "a root secret wrapped short",
      { ...PASSPHRASE_SLOT, wrappedRoot: SAVE_CASE.wrappedKey.slice(1) },
      WRAPPED,
    ],
    [
      "a root secret wrapped long",
      { ...PASSPHRASE_SLOT, wrappedRoot: `${SAVE_CASE.wrappedKey}A` },
      WRAPPED,
    ],
    [
      "a root secret outside base64",
      { ...PASSPHRASE_SLOT, wrappedRoot: `${SAVE_CASE.wrappedKey.slice(1)}.` },
      WRAPPED,
    ],
    [
      "a passphrase's slot at another count",
      { ...PASSPHRASE_SLOT, kdfIterations: KDF_ITERATIONS + 1 },
      `kdfIterations must be ${KDF_ITERATIONS}`,
    ],
    [
      "a passphrase's slot with a sealed secret",
      { ...PASSPHRASE_SLOT, sealedSecret: LINK_SLOT.sealedSecret },
      "sealedSecret is sent with a link's slot alone",
    ],
    [
      "a link's slot with a count",
      { ...LINK_SLOT, kdfIterations: KDF_ITERATIONS },
      "kdfIterations is sent with a passphrase's slot alone",
    ],
    ["a link's slot without its sealed secret", { ...LINK_SLOT, sealedSecret: null }, SEALED],
    [
      "a link's secret sealed short",
      { ...LINK_SLOT, sealedSecret: LINK_SLOT.sealedSecret.slice(1) },
      SEALED,
    ],
    ["a slot of another kind", { ...LINK_SLOT, kind: "pin" }, "kind must be passphrase or link"],
  ] as const)("refuses %s", (_, slot, message) => {
    expect(problem(KeySlot, slot)).toBe(message);
  });
});

describe("KeySlots", () => {
  const TOO_MANY = `keySlots must hold one passphrase slot at most and ${MAX_LINK_SLOTS} link slots at most`;
  const links = (n: number) => Array.from({ length: n }, (_, i) => linkSlot(i));

  // [case, slots, the first problem it names, or null when valid]
  it.each([
    ["one passphrase's slot", [PASSPHRASE_SLOT], null],
    ["one link's slot", [LINK_SLOT], null],
    ["a passphrase's slot and the most links'", [PASSPHRASE_SLOT, ...links(MAX_LINK_SLOTS)], null],
    ["none", [], "keySlots must hold a slot"],
    [
      "two passphrases' slots",
      [PASSPHRASE_SLOT, { ...PASSPHRASE_SLOT, slotId: LINK_SLOT.slotId }],
      TOO_MANY,
    ],
    ["a link's slot past the most", links(MAX_LINK_SLOTS + 1), TOO_MANY],
    [
      "a slot id twice",
      [PASSPHRASE_SLOT, { ...LINK_SLOT, slotId: PASSPHRASE_SLOT.slotId }],
      "keySlots must name each slot id once",
    ],
    ["no list", PASSPHRASE_SLOT, "keySlots must be a list of slots"],
  ] as const)("%s", (_, slots, message) => {
    expect(problem(KeySlots, slots)).toBe(message);
  });
});
