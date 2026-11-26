import { access, constants, stat } from "node:fs/promises";
import { CliError, describeFailure } from "./cli-error.ts";
import { type Cli, type OpenedClip, openClip, readClip } from "./clips.ts";
import { saveFile, shownFile, type ShownFile } from "./files.ts";
import { printable } from "./terminal.ts";

/** Where the files of a clip a command burns are saved, and whether over files already there. */
export type Saving = { folder: string; overwrite: boolean };

/**
 * Throws unless `folder` is a folder this process may write into: asked before a reveal, which
 * leaves no second try at saving what it returned.
 */
async function assertFolder(folder: string): Promise<void> {
  const writable = await access(folder, constants.W_OK).then(
    async () => (await stat(folder)).isDirectory(),
    () => false,
  );
  if (!writable) {
    throw new CliError("usage", `${printable(folder)} isn't a folder this can save into.`);
  }
}

/**
 * The clip `slug` names, opened as `openClip` does, once `saving.folder` is known to take the
 * files its reveal would return (`assertFolder`): a sealed clip is revealed only then.
 */
export const openToSave = (cli: Cli, slug: string, reveal: boolean, saving: Saving) =>
  openClip(cli, slug, reveal, () => assertFolder(saving.folder));

/** All a burned clip held, as `deliverBurned` gave it out. */
type Delivered = {
  text: string;
  /** The files whose names opened, by their real names. */
  files: ShownFile[];
  /** Where each file saved was written. */
  saved: string[];
  /** The names of the files not saved, each said on stderr. */
  unsaved: string[];
};

/**
 * Gives out everything the reveal that burned `opened` returned, which no one can fetch again:
 * its text to `showText` first, then every file into `saving.folder` (beside one of its name, or
 * over it with `overwrite`), a file that fails said on stderr while the rest are still saved.
 * Throws, before giving out anything, only when the text won't open (a wrong passphrase).
 */
async function deliverBurned(
  cli: Cli,
  opened: OpenedClip,
  saving: Saving,
  showText: (text: string) => void,
): Promise<Delivered> {
  const { clip, key } = opened;
  const { text } = await readClip(cli, clip, key);
  showText(text);
  const delivered: Delivered = { text, files: [], saved: [], unsaved: [] };
  for (const file of clip.files) {
    let shown: ShownFile | null = null;
    try {
      shown = await shownFile(cli, file, key);
      delivered.files.push(shown);
      const whenTaken = saving.overwrite ? "overwrite" : "beside";
      delivered.saved.push(await saveFile(cli, clip.slug, shown, key, saving.folder, whenTaken));
    } catch (err) {
      const name = shown?.name ?? file.id;
      delivered.unsaved.push(name);
      cli.io.stderr(`Couldn't save ${printable(name)}: ${describeFailure(err)}\n`);
    }
  }
  return delivered;
}

/** Throws when `delivered` left a file unsaved, which the burn took for good. */
function assertAllSaved({ unsaved }: Delivered): void {
  if (unsaved.length === 0) return;
  const which = unsaved.map(printable).join(", ");
  throw new CliError(
    "failed",
    `The clip was deleted when shown, and ${unsaved.length} of its files ` +
      `${unsaved.length === 1 ? "wasn't" : "weren't"} saved: ${which}.`,
  );
}

/** A clip as `get --json` writes it, and every command that burns one. */
export function clipJson(
  { slug, url }: { slug: string; url: string },
  { clip, burned }: OpenedClip,
  shown: { text: string; files: ShownFile[]; saved: string[] },
) {
  return {
    slug,
    url,
    text: shown.text,
    encrypted: clip.encrypted,
    burnAfterRead: clip.burnAfterRead,
    expiresAt: clip.expiresAt,
    burned,
    files: shown.files.map(({ name, mime, file }) => ({ name, mime, size: file.size })),
    saved: shown.saved,
  };
}

/**
 * Writes to stdout everything the reveal that burned `opened` returned (`deliverBurned`): the
 * text as `get` writes it, or with `json` the clip as `clipJson` does once its files are saved as
 * `saving` says. Resolves with the text; throws after, when a file wasn't saved
 * (`assertAllSaved`).
 */
export async function outputBurned(
  cli: Cli,
  target: { slug: string; url: string },
  opened: OpenedClip,
  saving: Saving,
  json: boolean,
): Promise<string> {
  const delivered = await deliverBurned(cli, opened, saving, (text) => {
    if (!json) cli.io.stdout(text);
  });
  if (json) cli.io.stdout(`${JSON.stringify(clipJson(target, opened, delivered))}\n`);
  assertAllSaved(delivered);
  return delivered.text;
}
