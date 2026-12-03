import type { HeldLink } from "@copypaste/core/clip-link";
import { MAX_ENTRY_BYTES } from "@copypaste/core/limits";
import { textBytes } from "@copypaste/core/text-size";
import { CliError } from "./cli-error.ts";
import { type Cli, untilAnswered } from "./clips.ts";

/** What `send` says of text longer than one entry holds, before anything is asked of the site. */
export const ENTRY_TOO_LONG = `Too long to send at once: an entry holds ${MAX_ENTRY_BYTES / 1024} KB. Send it in smaller parts.`;

/**
 * What `send` says when the entry key it was handed isn't the one its link was given for, or the
 * clip isn't encrypted as its link says.
 */
export const ENTRY_KEY_UNKNOWN =
  "Not sent: this link couldn't check where the text would go. Ask whoever gave it to you for a new one.";

/**
 * Sends `text` into the clip the write-only link `held` leads to: asks how to seal for it
 * (`GET /api/clip/by-link/inbox`, naming the link alone, never the clip's name, which its holder
 * never learns), seals it to an encrypted clip's entry public key once the link's own code fits
 * it, and sends it until the site answers for good, once. Throws a usage `CliError` for text
 * longer than an entry holds, a `refused` one when it can't seal to the entry key its link was
 * given for or the clip isn't encrypted as its link says (`ENTRY_KEY_UNKNOWN`: nothing is sent),
 * and the site's refusal: `linkGone` for a link
 * that leads to no clip, `entriesFull` for a clip holding as much as it may.
 */
export async function sendByLink(cli: Cli, held: HeldLink, text: string): Promise<void> {
  if (textBytes(text) > MAX_ENTRY_BYTES) throw new CliError("usage", ENTRY_TOO_LONG);
  const link = await cli.linkKeys.holderLinkOf("write", held.secret);
  const { inbox } = await cli.api.byLink.inbox(link);
  // Whatever keeps it from sending as its link was given to: nothing is sent.
  const body = await cli.entryKeys.entryFor(held, inbox, text).catch(() => {
    throw new CliError("refused", ENTRY_KEY_UNKNOWN);
  });
  await untilAnswered(cli, (idempotencyKey) =>
    cli.api.byLink.sendEntry(link, body, { idempotencyKey }),
  );
}
