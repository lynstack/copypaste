import type { Command } from "commander";
import type { CliIo } from "../cli-io.ts";
import { qrCode } from "../qr.ts";

/** The options of how a command that writes a clip hands its link on. */
export type ShareOptions = { copy?: boolean; qr?: boolean };

/** Adds the options of how a command hands on the link of the clip it wrote. */
export function withShareOptions(command: Command): Command {
  return command
    .option("--copy", "copy the clip's link to the clipboard")
    .option("--qr", "show the link as a QR code on standard error, to open it on a phone");
}

/**
 * Hands on `url` as `options` ask: to the clipboard, as a QR code on stderr; said on stderr. Run
 * once the link is written, so a clipboard that fails throws with the link already out.
 */
export async function shareLink(io: CliIo, url: string, options: ShareOptions) {
  if (options.qr === true) io.stderr(qrCode(url));
  if (options.copy === true) {
    await io.desktop.copy(url);
    io.stderr("Copied the link.\n");
  }
}
