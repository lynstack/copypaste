import type { TransferEntry } from "../../model/transfer/tab-transfers";

/**
 * What a transfer asks of the person, shown over the page until answered or closed: the invite
 * to take a file, the code to compare, or why it ended where the person must read it. Null: it
 * shows as a row among the clip's files alone.
 */
export type TransferPrompt = "invite" | "compare" | "mismatch" | "noRoute" | "unsupported" | null;

/** The prompt `entry` shows (`TransferPrompt`). */
export function promptOf(entry: TransferEntry): TransferPrompt {
  const { state, role } = entry;
  switch (state.phase) {
    case "waiting":
      return role === "receiving" ? "invite" : null;
    case "comparing":
      return "compare";
    case "ended":
      if (state.reason === "mismatch" || state.reason === "noRoute") return state.reason;
      // The receiver's own browser can't take it: the sender's row says so of the other device.
      return state.reason === "unsupported" && role === "receiving" ? "unsupported" : null;
    default:
      return null;
  }
}

/** The transfer whose prompt shows: the oldest that has one, as the list keeps them. */
export const promptShown = (entries: readonly TransferEntry[]) =>
  entries.find((entry) => promptOf(entry) !== null) ?? null;

/** Whether a row of `entry` shows among the clip's files: every transfer without a prompt. */
export const showsRow = (entry: TransferEntry) => promptOf(entry) === null;
