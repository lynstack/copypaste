// The migrations as files: one per change in migrations/, each an `up` dbmate applies and a
// `down` that refuses, since they only go forward.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import releasedMigrations from "./released-migrations.json" with { type: "json" };

/**
 * The folder of the migrations: beside src/ in the workspace, and at the same place relative to
 * this module's build in the published package (its tsdown config copies them there).
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

/** The markers dbmate splits a migration file by. */
export const UP_MARKER = "-- migrate:up";
export const DOWN_MARKER = "-- migrate:down";

/** The migrations, by file name, in the order they apply. */
export const MIGRATION_FILES: readonly string[] = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith(".sql"))
  .sort();

/** A migration file's text. */
export const migrationText = (file: string): string =>
  readFileSync(new URL(file, new URL("../migrations/", import.meta.url)), "utf8");

/** What a migration does going forward: its file's text before the down block. */
export const upSql = (file: string): string => upPart(file, migrationText(file));

/**
 * The part of `text`, the migration `file`'s, before its down block. Throws, naming the file,
 * unless it starts with the up marker and holds a down block.
 */
export function upPart(file: string, text: string): string {
  const down = text.indexOf(`\n${DOWN_MARKER}`);
  if (!text.startsWith(UP_MARKER) || down < 0) {
    throw new Error(`${file} must start with "${UP_MARKER}" and hold a "${DOWN_MARKER}" block`);
  }
  return text.slice(0, down);
}

/**
 * Each migration a published release of `@lynstack/copypaste` holds, by file name, with the
 * SHA-256 of its text (hex): a deployment may have applied it, so it never changes. Making a
 * version (`pnpm release:version`) adds the migrations not listed yet to the file it is read
 * from (`releasingEveryMigration`); none is released so far.
 */
export const RELEASED_MIGRATIONS: Readonly<Record<string, string>> = releasedMigrations;

/** The SHA-256 of a migration's text, in hex, as `RELEASED_MIGRATIONS` records it. */
export const migrationHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

/** The SHA-256 of the migration `file`'s text, as it holds it now. */
const hashOf = (file: string) => migrationHash(migrationText(file));

/**
 * The released migrations, of `released`, whose file is gone or holds other text than it was
 * released with, by file name; empty when every one is as released.
 */
export const changedReleasedMigrations = (released: Readonly<Record<string, string>>): string[] =>
  Object.entries(released)
    .filter(([file, hash]) => !MIGRATION_FILES.includes(file) || hashOf(file) !== hash)
    .map(([file]) => file);

/**
 * What keeps a release from holding the migrations as `released` lists them, one line each: a
 * migration it doesn't list, and a listed one gone or changed (`changedReleasedMigrations`).
 * Empty when it lists every migration with the hash of its text.
 */
export const notAsReleased = (released: Readonly<Record<string, string>>): string[] => [
  ...MIGRATION_FILES.filter((file) => !Object.hasOwn(released, file)).map(
    (file) => `${file} is not in RELEASED_MIGRATIONS: add it with its hash, ${hashOf(file)}`,
  ),
  ...changedReleasedMigrations(released).map(
    (file) => `${file} is gone or changed since it was released`,
  ),
];

/**
 * Every migration with the hash of its text, as a release lists them in `RELEASED_MIGRATIONS`.
 * Throws, naming them, when one `released` lists is gone or changed: its release can't change.
 */
export function releasingEveryMigration(
  released: Readonly<Record<string, string>>,
): Record<string, string> {
  const changed = changedReleasedMigrations(released);
  if (changed.length > 0) {
    throw new Error(`Gone or changed since released: ${changed.join(", ")}`);
  }
  return Object.fromEntries(MIGRATION_FILES.map((file) => [file, hashOf(file)]));
}
