import { createHash, randomUUID } from "node:crypto";
import { linkSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * A file name that hides what it is for: a hash of `parts`, never one of them (a clip's name is
 * its secret). A hash with no secret still lets someone who reads the folder confirm a guess, as
 * the browser's storage keys do.
 */
export const hashedName = (...parts: string[]) =>
  createHash("sha256").update(parts.join("\n")).digest("hex");

/** Removes `file`, if it is there; answers nothing either way. */
export function removeQuietly(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // Gone already, or never written.
  }
}

/**
 * How `writePrivateFile` puts a file in place: over the one there (`replace`), or only when there
 * is none (`create`), so of two runs writing at once the first's stands.
 */
export type Placing = "replace" | "create";

/**
 * Writes `text` as `file`, readable by this user alone (0600, its folder made 0700), whole: to a
 * file of a name no other run takes, created afresh (never a link a crashed run left), then put
 * in place as `placing` says, so no run reads it half written. Answers whether it is in place:
 * false when it couldn't be written, or `create` found a file there. Leaves no other file.
 */
export function writePrivateFile(
  file: string,
  text: string,
  placing: Placing = "replace",
): boolean {
  const written = `${file}.${randomUUID()}.tmp`;
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(written, text, { mode: 0o600, flag: "wx" });
    // A link fails on a file there already, where a rename would write over it.
    if (placing === "create") linkSync(written, file);
    else renameSync(written, file);
    return true;
  } catch {
    return false;
  } finally {
    // Linked, or left by a step that failed; renamed, it is gone already.
    removeQuietly(written);
  }
}
