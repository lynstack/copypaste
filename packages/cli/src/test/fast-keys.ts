import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { vi } from "vitest";

/** The PBKDF2 iterations a test's passphrase slot is derived with: few, to stay fast. */
const FEW_ITERATIONS = 1_000;

/**
 * `passphraseSlotKeys` for a test, made from `real`, `@copypaste/crypto/clip-keys`'s own: the
 * same keys for the same passphrase and salt, derived at `FEW_ITERATIONS` whatever the count
 * asked, which its calls record. PBKDF2's slow iterations are paid only by @copypaste/crypto's own
 * test of them.
 */
export const fastSlotKeys = (real: typeof ClipKeys.passphraseSlotKeys) =>
  vi.fn((passphrase: string, salt: string, _iterations: number) =>
    real(passphrase, salt, FEW_ITERATIONS),
  );
