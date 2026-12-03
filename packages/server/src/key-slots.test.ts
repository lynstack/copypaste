import { LINK_SLOT, PASSPHRASE_SLOT } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { newKeySlot, toKeySlot } from "./key-slots.ts";
import { SLOT_ROWS } from "./test/clip-fixtures.ts";

describe("key slots", () => {
  it.each([PASSPHRASE_SLOT, LINK_SLOT])(
    "stores a $kind slot as sent, and answers it so",
    (slot) => {
      const stored = SLOT_ROWS.find((row) => row.slot_id === slot.slotId);
      const { key_id: _key, created_at: _at, seq: _seq, ...sent } = stored ?? {};
      expect(newKeySlot(slot)).toEqual(sent);
      expect(stored && toKeySlot(stored)).toEqual(slot);
    },
  );

  it.each([
    [
      "a link's slot without its sealed secret",
      { ...newKeySlot(LINK_SLOT), sealed_secret: null },
      "A link's slot has no sealed secret",
    ],
    [
      "a passphrase's slot without its count",
      { ...newKeySlot(PASSPHRASE_SLOT), kdf_iterations: null },
      "A passphrase's slot has no iteration count",
    ],
  ])("fails on %s, which the database never holds", (_, row, message) => {
    expect(() => toKeySlot(row)).toThrow(message);
  });
});
