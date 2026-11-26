import { readFile } from "node:fs/promises";
import { isStorableText } from "@copypaste/core/text-size";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { printable } from "./terminal.ts";

/** The bytes of the file at `path`; throws a usage error naming it when it can't be read. */
export async function readInput(path: string): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await readFile(path));
  } catch {
    throw new CliError("usage", `Can't read ${printable(path)}.`);
  }
}

/** `bytes` as UTF-8, a byte-order mark dropped; null when they aren't UTF-8. */
function utf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** `text` when a clip can hold it (`isStorableText`); else throws `notText`, saying `instead`. */
function clipText(text: string | null, instead: string): string {
  if (text !== null && isStorableText(text)) return text;
  throw new CliError("usage", instead, "notText");
}

/**
 * The text a command writes: the clipboard's with `paste`, else the file `path` names, else
 * standard input (also for "-"). Throws, before anything is sent, for a file given beside
 * `paste`, a file it can't read, and input that isn't text a clip can hold (`isStorableText`): not
 * UTF-8, or holding a NUL, as a binary file does, which goes as a file.
 */
export async function textFrom(
  io: CliIo,
  path: string | undefined,
  { paste = false }: { paste?: boolean } = {},
): Promise<string> {
  if (paste) {
    if (path !== undefined) {
      throw new CliError(
        "usage",
        "Take the text from a file or the clipboard (--paste), not both.",
      );
    }
    return clipText(await io.desktop.paste(), "The clipboard holds text no clip can hold.");
  }
  if (path === undefined || path === "-") {
    return clipText(
      utf8(await io.readStdin()),
      "Standard input isn't text a clip can hold. Save it to a file and attach that with copypaste upload.",
    );
  }
  return clipText(
    utf8(await readInput(path)),
    `${printable(path)} isn't text a clip can hold. Attach it with copypaste upload instead.`,
  );
}
