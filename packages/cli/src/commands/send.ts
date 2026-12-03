import { SENDING_LINK_KINDS } from "@copypaste/core/access";
import type { Command } from "commander";
import { CliError } from "../cli-error.ts";
import { refusedHolder } from "../clip-target.ts";
import { sendByLink } from "../send-by-link.ts";
import { textFrom } from "../text-input.ts";
import type { CommandContext } from "./context.ts";
import { type PasteOption, withPasteOption } from "./paste-option.ts";

/** What `send` says of a clip's name or link, which `put` and `append` write by. */
const SEND_TAKES_A_LINK =
  "copypaste send takes a write-only link. To write a clip by its name, use put or append.";

/**
 * `send <link> [file]`: sends text into the clip a write-only link leads to, reading nothing of
 * it. The clip's devices merge it into its text.
 */
export function addSend(program: Command, { io, onAny, result }: CommandContext) {
  withPasteOption(
    program
      .command("send")
      .description("send text into a clip by a write-only link of it")
      .argument("<link>", "a write-only link of the clip")
      .argument("[file]", "where the text is (default: standard input)"),
  ).action(async (arg: string, file: string | undefined, options: PasteOption) => {
    const named = onAny(arg);
    if (named.form !== "holder") throw new CliError("usage", SEND_TAKES_A_LINK);
    if (!SENDING_LINK_KINDS.includes(named.kind)) throw refusedHolder(named.kind);
    const text = await textFrom(io, file, options);
    if (text === "") throw new CliError("usage", "Nothing to send: the text is empty.");
    await sendByLink(named.cli, named, text);
    result({ sent: true }, "");
    io.stderr("Sent.\n");
  });
}
