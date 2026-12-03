import { KEPT_WHILE_USED_NAME, parseLifetime, type Lifetime } from "@copypaste/core/limits";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { type Command, InvalidArgumentError, Option } from "commander";
import type { CliIo } from "../cli-io.ts";
import { clipUrl } from "../clip-target.ts";
import { assertMay, type Cli, loadClip } from "../clips.ts";
import { newPassphrase, passphrase, PASSPHRASE_ENV } from "../passphrase.ts";
import type { NewClip } from "../writes.ts";
import type { OnClip } from "./context.ts";

/** A lifetime as `--expires` names it ("15m", "2h", "in-use"); the site says which it offers. */
function lifetimeArgument(name: string): Lifetime {
  const lifetime = parseLifetime(name);
  if (lifetime !== undefined) return lifetime;
  throw new InvalidArgumentError(
    `Name a lifetime in minutes, hours or days, such as 15m, 1h or 7d, or ${KEPT_WHILE_USED_NAME}.`,
  );
}

/** The options of a clip a command may make. */
export type NewClipOptions = {
  encrypt?: boolean;
  secretLink?: boolean;
  burn?: boolean;
  expires?: Lifetime;
};

/** The settings of a clip a command makes, from its options: a secret link's secret made now. */
export function newClipOf(options: NewClipOptions): NewClip {
  return {
    encrypt: options.encrypt === true,
    linkSecret: options.secretLink === true ? newLinkSecret() : null,
    burnAfterRead: options.burn === true,
    ttlMinutes: options.expires,
  };
}

/**
 * The link a command prints for the clip `target` names: with the secret of the secret link it
 * made, when it `made` the clip as one; else the link it was given.
 */
export const linkOf = (target: OnClip, newClip: NewClip, made: boolean) =>
  made && newClip.linkSecret !== null
    ? clipUrl({ ...target, secret: newClip.linkSecret })
    : target.url;

/** Whether a command was asked for any setting of a new clip. */
const setsNewClip = (options: NewClipOptions) =>
  options.encrypt === true ||
  options.secretLink === true ||
  options.burn === true ||
  options.expires !== undefined;

/** Says on stderr that the new clip's settings were left alone, unless the command `made` it. */
export function noteExisting(io: CliIo, options: NewClipOptions, made: boolean) {
  if (!made && setsNewClip(options)) {
    io.stderr(
      "The clip exists, so --encrypt, --secret-link, --burn and --expires changed nothing.\n",
    );
  }
}

/** Adds the options of a clip a command may make. */
export function withNewClipOptions(command: Command): Command {
  return command
    .option("--encrypt", `encrypt a new clip with a passphrase (${PASSPHRASE_ENV}, else asked)`)
    .addOption(
      new Option(
        "--secret-link",
        "encrypt a new clip with a key its printed link carries",
      ).conflicts("encrypt"),
    )
    .option("--burn", "make a new clip burn after reading")
    .option(
      "--expires <lifetime>",
      `how long a new clip lasts: 15m, 1h, 7d, … or ${KEPT_WHILE_USED_NAME}, as the site offers`,
      lifetimeArgument,
    );
}

/**
 * `cli` with the passphrase its write needs had first, as `PASSPHRASE_ENV`: before any text is
 * read from the terminal, which ends standard input, and once however many names `put` tries.
 * `slug`: the clip written to, null for a new name. A clip's is the one asked as its load opened
 * it (`loadClip`), kept to open it again once re-keyed meanwhile; a new clip's is asked now when
 * it is encrypted (`--encrypt`). Unchanged when the passphrase is set already or the write needs
 * none: an unencrypted clip, one opened by the secret the command's link carries, or a new one not
 * encrypted. Throws, before the text is read, when the clip may not be edited (`assertMay`), and
 * as `loadClip` does: for a clip encrypted in a form the CLI can't read, one with no passphrase's
 * slot at a link without a secret, or a passphrase that doesn't open it.
 */
export async function withPassphraseFirst(
  cli: Cli,
  slug: string | null,
  options: NewClipOptions,
): Promise<Cli> {
  let asked: string | null = null;
  const ask = async () => (asked = await passphrase(cli.io));
  const clip = slug === null ? null : await loadClip(cli, slug, ask);
  // Refused before the text is typed, which the clip couldn't take.
  if (clip) assertMay("edit", clip);
  // Each reads `PASSPHRASE_ENV` first, so one set already is the one kept.
  const had = clip ? asked : options.encrypt === true ? await newPassphrase(cli.io) : null;
  if (had === null) return cli;
  return { ...cli, io: { ...cli.io, env: { ...cli.io.env, [PASSPHRASE_ENV]: had } } };
}
