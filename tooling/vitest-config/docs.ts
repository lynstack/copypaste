import { repoFile } from "./repo-file.ts";

/**
 * The text of one documentation file, by its path from the repository's root
 * (`docs/architecture/live-sync.md`), for tests that check a number it states against the
 * constant behind it: the docs are for people, so they spell numbers out, and a test keeps them
 * true.
 */
export const doc = (file: string) => repoFile(file);

/** `doc`, each run of spaces and line breaks one space: for facts a wrapped line splits. */
export const docOneLine = (file: string) => doc(file).replace(/\s+/g, " ");
