import { isShortPassphrase, PASSPHRASE_ADVISED_CHARACTERS } from "@copypaste/core/limits";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";

/** The environment variable a script gives the passphrase in, as no option takes it. */
export const PASSPHRASE_ENV = "COPYPASTE_PASSPHRASE";

/**
 * The passphrase of an encrypted clip: `COPYPASTE_PASSPHRASE`, else asked at the terminal without
 * echo. No option takes it: one would end up in the shell's history and the process list. Throws
 * when there is neither, or the person gives none.
 */
export async function passphrase(io: CliIo, question = "Passphrase: "): Promise<string> {
  const given = io.env[PASSPHRASE_ENV];
  if (given) return given;
  if (!io.interactive) {
    throw new CliError(
      "passphrase",
      `This clip is encrypted. Set ${PASSPHRASE_ENV} to its passphrase.`,
    );
  }
  const typed = await io.askSecret(question);
  if (!typed) throw new CliError("passphrase", "No passphrase given.");
  return typed;
}

/**
 * The passphrase a new encrypted clip is made with: as `passphrase` gets it, asked twice at the
 * terminal so a typo can't lock the clip for good.
 */
export async function newPassphrase(io: CliIo): Promise<string> {
  const first = await passphrase(io, "New passphrase: ");
  if (io.env[PASSPHRASE_ENV]) return first;
  const again = await io.askSecret("Repeat it: ");
  if (again !== first) throw new CliError("passphrase", "The passphrases don't match.");
  return first;
}

/** What the CLI says of a clip it made under a passphrase `isShortPassphrase` calls short. */
export const SHORT_PASSPHRASE =
  `This passphrase is short, so it is easy to guess: ` +
  `${PASSPHRASE_ADVISED_CHARACTERS} characters or more is safer.\n`;

/** Says `SHORT_PASSPHRASE` on stderr when `made` is a short passphrase a clip was made under. */
export function noteShortPassphrase(io: CliIo, made: string) {
  if (isShortPassphrase(made)) io.stderr(SHORT_PASSPHRASE);
}
