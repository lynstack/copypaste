import { openAsBlob } from "node:fs";
import {
  access,
  constants,
  copyFile,
  link,
  mkdir,
  mkdtemp,
  open,
  rename,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CollectSealed, HeldKey, SealKey } from "@copypaste/client/sealing";
import { OPAQUE_MIME, splitByFileLimits } from "@copypaste/core/files";
import { takesFiles, type SiteLimits } from "@copypaste/core/limits";
import type { ClipFile, ClipPayload } from "@copypaste/protocol/api";
import { CliError } from "./cli-error.ts";
import {
  assertMay,
  type Cli,
  cliResending,
  type ContentKey,
  isSealed,
  openKeyFor,
  loadClip,
  type OpenedClip,
  sealedRefusal,
  wrongKey,
} from "./clips.ts";
import { REFUSAL_WORDS } from "./failure-words.ts";
import { printable } from "./terminal.ts";
import { createClip, type NewClip } from "./writes.ts";

/**
 * A file's type by its extension, for common ones; anything else is opaque. A browser's upload
 * takes the type its system knows instead; the page previews by type (`previewKind`).
 */
const MIME_OF: Readonly<Record<string, string>> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".html": "text/html",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
};

/** The type a file named `name` is uploaded as. */
export const mimeOf = (name: string) => MIME_OF[path.extname(name).toLowerCase()] ?? OPAQUE_MIME;

/** A file of a clip as a person knows it: its real name and type, opened when encrypted. */
export type ShownFile = { file: ClipFile; name: string; mime: string };

/**
 * `file`'s own key, unwrapped under its clip's `key`; null for a file with no key of its own, and
 * for one whose key doesn't unwrap under it.
 */
const fileKeyOf = (cli: Cli, file: ClipFile, key: SealKey) =>
  cli.clipKeys.fileKeyOf(key, file).catch(() => null);

/**
 * `file` under its real name, opened under its own key, unwrapped under its clip's `key`. Throws
 * for a name that won't open, worded for how the clip's key was opened (`wrongKey`).
 */
export async function shownFile(
  cli: Cli,
  file: ClipFile,
  key: ContentKey | null,
): Promise<ShownFile> {
  if (!key) return { file, name: file.name, mime: file.mime };
  const fileKey = await fileKeyOf(cli, file, key);
  const meta = fileKey && (await cli.sealing.openFileMeta(fileKey, file.name));
  if (!meta) throw wrongKey(key.opener.kind);
  return { file, ...meta };
}

/** `clip`'s files under their real names (`shownFile`); throws for a name that won't open. */
export const shownFiles = (cli: Cli, clip: Pick<ClipPayload, "files">, key: ContentKey | null) =>
  Promise.all(clip.files.map((file) => shownFile(cli, file, key)));

/**
 * The files of the clip `slug` names, by their real names. Refuses a burn-after-read clip sealed
 * to this device, which listing would delete.
 */
export async function listFiles(cli: Cli, slug: string): Promise<ShownFile[]> {
  const clip = await loadClip(cli, slug);
  if (!clip) throw new CliError("notFound", REFUSAL_WORDS.notFound);
  if (isSealed(clip)) throw sealedRefusal();
  return shownFiles(cli, clip, await openKeyFor(cli, clip));
}

/**
 * Throws unless every one of `files` may be attached to a clip holding `held` files, by the
 * site's `limits` (`splitByFileLimits`): an upload attaches all of them or none, and none on a
 * site that takes no files (`takesFiles`), refused as `filesOff`.
 */
function assertAdmitted(
  files: readonly { at: string; size: number }[],
  held: number,
  limits: Pick<SiteLimits, "maxFileBytes" | "maxFiles">,
) {
  if (!takesFiles(limits)) throw new CliError("refused", REFUSAL_WORDS.filesOff, "filesOff");
  const { empty, tooBig, overCount } = splitByFileLimits(files, held, limits);
  const [firstEmpty] = empty;
  if (firstEmpty) {
    const why = `${printable(firstEmpty.at)} is empty, and empty files can't be attached.`;
    throw new CliError("refused", why, "emptyFile");
  }
  const [firstBig] = tooBig;
  if (firstBig) {
    const limit = `${Math.floor(limits.maxFileBytes / 1024 / 1024)} MB`;
    const why = `${printable(firstBig.at)} is over ${limit}, this site's limit for a file.`;
    throw new CliError("refused", why, "fileTooLarge");
  }
  if (overCount === 0) return;
  const has = held > 0 ? `; this one has ${held}` : "";
  const why = `A clip holds at most ${limits.maxFiles} files on this site${has}.`;
  throw new CliError("refused", why, "filesFull");
}

/** The file at `at`, read from disk only as it is sent; throws a usage error when it can't be. */
async function fileAt(at: string): Promise<Blob> {
  try {
    return await openAsBlob(at);
  } catch {
    throw new CliError("usage", `Can't read ${printable(at)}.`);
  }
}

/** Writes all of `bytes` to the new file `to`, a part at a time. */
async function writeNew(to: string, bytes: ReadableStream<Uint8Array>): Promise<void> {
  const file = await open(to, "wx");
  try {
    for await (const part of bytes) await file.write(part);
  } finally {
    await file.close();
  }
}

/**
 * Runs `upload` with a way to collect a file's encrypted bytes (`sealFile`) in a file of a folder
 * of this run's own, so a large file is never held in memory; the folder is deleted after.
 */
async function withSealedOnDisk<T>(upload: (collect: CollectSealed) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(path.join(tmpdir(), "copypaste-sealed-"));
  try {
    return await upload(async (sealed) => {
      const at = path.join(folder, "sealed");
      await writeNew(at, sealed);
      return openAsBlob(at);
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/**
 * Attaches the files at `paths` to the clip `slug` names, when encrypted each sealed under a key
 * of its own, wrapped under the clip's key;
 * makes an empty clip under `newClip` first when there is none, or attaches to the one another
 * device made meanwhile. Opens every file before sending any, so one missing, empty, too large or
 * past the clip's room stops the whole upload; each is read from disk as it is sent, its
 * encrypted bytes kept in a temporary file meanwhile. Calls `onAttached` with each name as it is
 * attached, so a failure later still tells which were; returns the names attached, and whether
 * it made the clip (false when the clip existed, or another device made it meanwhile).
 */
export async function uploadFiles(
  cli: Cli,
  slug: string,
  paths: readonly string[],
  newClip: NewClip,
  onAttached: (name: string) => void = () => {},
): Promise<{ attached: string[]; created: boolean }> {
  const limits = await cli.limits();
  const files = await Promise.all(
    paths.map(async (at) => {
      const body = await fileAt(at);
      return { at, name: path.basename(at), body, size: body.size };
    }),
  );
  assertAdmitted(files, 0, limits);
  const found = await loadClip(cli, slug);
  if (found) assertMay("attachFiles", found);
  const made = found ? null : await createClip(cli, slug, "", newClip);
  // Made here, or by another device once the name was found free: attached to as it is.
  const clip = found ?? (await loadClip(cli, slug));
  if (clip && !found && !made) assertMay("attachFiles", clip);
  if (!clip || isSealed(clip)) throw new CliError("notFound", REFUSAL_WORDS.notFound);
  assertAdmitted(files, clip.files.length, limits);
  const key = made ? made.key : await openKeyFor(cli, clip);
  const ref = { slug, createdAt: clip.createdAt };
  for (const { name, body } of files) {
    const fileKey = key && (await cli.clipKeys.newFileKey(key));
    const meta = { name, mime: mimeOf(name) };
    await withSealedOnDisk(async (collect) => {
      const sealed = await cli.sealing.sealFile(fileKey, meta, body, collect);
      await cli.api.uploadFile(ref, sealed.meta, sealed.body, { resending: cliResending(cli.io) });
    });
    cli.io.stderr(`Attached ${printable(name)}\n`);
    onAttached(name);
  }
  return { attached: files.map(({ name }) => name), created: made !== null };
}

/**
 * A name a downloaded file may take in a folder: the base of its own, never one that leaves the
 * folder or names it.
 */
function safeName(name: string): string {
  const base = path.basename(name.replaceAll("\\", "/"));
  if (base === "" || base === "." || base === "..")
    throw new CliError("usage", `Can't save a file named ${printable(name)}.`);
  return base;
}

/**
 * What saving a file does when its name is taken in the folder: refuse, write over the file
 * there, or take the first free name beside it ("a (1).txt").
 */
export type WhenTaken = "refuse" | "overwrite" | "beside";

/** How many names, the file's own first, `beside` tries. */
const MAX_NAMES_BESIDE = 100;

const errorCode = (err: unknown) => (err instanceof Error && "code" in err ? err.code : null);

/**
 * Gives the complete file at `from` the name `to`, as `whenTaken` says of a name taken: written
 * over it, or left alone. Resolves whether `to` is now that file; false when the name was taken
 * and kept. Throws when `to` can't be written.
 */
async function placeAt(from: string, to: string, overwrite: boolean): Promise<boolean> {
  if (overwrite) {
    await rename(from, to);
    return true;
  }
  try {
    // A second name for the same file, which fails on a name taken; where that fails, as on a
    // file system with no such thing, a copy that fails on a name taken too.
    await link(from, to).catch(() => copyFile(from, to, constants.COPYFILE_EXCL));
    return true;
  } catch (err) {
    if (errorCode(err) === "EEXIST") return false;
    throw err;
  }
}

/**
 * Writes `bytes` into `folder` under `name`, as `whenTaken` says; returns the path written. The
 * bytes go to a file of another name in the folder first, part by part, which takes the name only
 * once complete: bytes that fail to arrive or to open leave no file, and one written over stays
 * as it was. The error of `bytes` is thrown as it is.
 */
async function writeInto(
  folder: string,
  name: string,
  bytes: ReadableStream<Uint8Array>,
  whenTaken: WhenTaken,
) {
  // In a folder this may write into: `makeSaveFolder` saw to it before anything was fetched.
  const parts = await mkdtemp(path.join(folder, ".copypaste-"));
  try {
    const whole = path.join(parts, "file");
    await writeNew(whole, bytes);
    const { name: stem, ext } = path.parse(name);
    for (let i = 0; i < MAX_NAMES_BESIDE; i++) {
      const to = path.join(folder, i === 0 ? name : `${stem} (${i})${ext}`);
      const placed = await placeAt(whole, to, whenTaken === "overwrite").catch(() => {
        throw new CliError("usage", `Can't write ${printable(to)}.`);
      });
      if (placed) return to;
      if (whenTaken === "refuse")
        throw new CliError("usage", `${printable(to)} exists. Pass --force to write over it.`);
    }
    throw new CliError("usage", `No free name for ${printable(name)} in ${printable(folder)}.`);
  } finally {
    await rm(parts, { recursive: true, force: true });
  }
}

/**
 * Makes `folder`, and the folders above it, when missing; throws unless it is then a folder this
 * process may write into. Called before anything is saved, and before a reveal, which leaves no
 * second try at saving what it returned.
 */
export async function makeSaveFolder(folder: string): Promise<void> {
  // `mkdir` fails on a path that is, or lies under, a file.
  const writable = await mkdir(folder, { recursive: true })
    .then(() => access(folder, constants.W_OK))
    .then(
      () => true,
      () => false,
    );
  if (!writable) {
    throw new CliError("usage", `${printable(folder)} isn't a folder this can save into.`);
  }
}

/**
 * Downloads `shown`, a file of the clip `slug` names (by the link it came with, else one asked
 * for), opens it under its own key, unwrapped under its clip's `key`, as it arrives, and writes
 * it into `folder` as `whenTaken` says (`writeInto`), said on stderr. Returns the path written.
 */
export async function saveFile(
  cli: Cli,
  slug: string,
  { file, name }: ShownFile,
  key: HeldKey | null,
  folder: string,
  whenTaken: WhenTaken,
): Promise<string> {
  const url = file.url ?? (await cli.api.fileUrl(slug, file.id)).url;
  const res = await fetch(url);
  if (!res.ok || !res.body)
    throw new CliError("failed", `Couldn't download ${printable(name)} (error ${res.status}).`);
  const fileKey = key && (await cli.clipKeys.fileKeyOf(key, file));
  const opened = fileKey ? cli.sealing.openFileStream(fileKey, res.body) : res.body;
  const to = await writeInto(folder, safeName(name), opened, whenTaken);
  cli.io.stderr(`Saved ${printable(to)}\n`);
  return to;
}

/**
 * Saves the files of `opened`, a clip still there to fetch again, into `folder`, made when missing
 * (`makeSaveFolder`), opened under its key: only those `names` names when given. Never writes over
 * a file there unless `overwrite`. Returns the paths written.
 */
export async function downloadFiles(
  cli: Cli,
  opened: Pick<OpenedClip, "clip" | "key">,
  names: readonly string[],
  { folder, overwrite }: { folder: string; overwrite: boolean },
): Promise<string[]> {
  const { clip, key } = opened;
  const files = await shownFiles(cli, clip, key);
  const missing = names.filter((name) => !files.some((shown) => shown.name === name));
  if (missing.length > 0)
    throw new CliError("notFound", `No file named ${missing.join(", ")} in this clip.`);
  const chosen = names.length === 0 ? files : files.filter((shown) => names.includes(shown.name));
  if (chosen.length === 0) throw new CliError("notFound", "This clip has no files.");
  await makeSaveFolder(folder);
  const saved: string[] = [];
  for (const shown of chosen) {
    const whenTaken = overwrite ? "overwrite" : "refuse";
    saved.push(await saveFile(cli, clip.slug, shown, key, folder, whenTaken));
  }
  return saved;
}
