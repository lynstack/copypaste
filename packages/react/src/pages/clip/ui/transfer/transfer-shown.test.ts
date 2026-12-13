import { describe, expect, it } from "vitest";
import type { TransferState } from "#/shared/direct-transfer";
import { promptOf, promptShown, showsRow, type TransferPrompt } from "./transfer-shown";
import type { TransferEntry } from "../../model/transfer/tab-transfers";

const entry = (role: TransferEntry["role"], state: TransferState, id = "t"): TransferEntry => ({
  id,
  role,
  peer: "p",
  peerName: null,
  file: { name: "a", size: 1, type: "" },
  state,
});
const comparing = {
  phase: "comparing",
  code: "1",
  options: null,
  confirmed: false,
  peerConfirmed: false,
} as const;
const ended = (reason: Extract<TransferState, { phase: "ended" }>["reason"]) =>
  ({ phase: "ended", reason, byPeer: false }) as const;

describe("promptOf", () => {
  it.each<[TransferEntry["role"], TransferState, TransferPrompt]>([
    ["receiving", { phase: "waiting" }, "invite"],
    ["sending", { phase: "waiting" }, null],
    ["sending", { phase: "connecting" }, null],
    ["sending", comparing, "compare"],
    ["receiving", comparing, "compare"],
    ["sending", { phase: "moving", bytes: 0, total: 1, held: false, reconnecting: false }, null],
    ["sending", { phase: "done", total: 1 }, null],
    ["sending", ended("mismatch"), "mismatch"],
    ["receiving", ended("noRoute"), "noRoute"],
    ["receiving", ended("unsupported"), "unsupported"],
    ["sending", ended("unsupported"), null],
    ["sending", ended("lost"), null],
    ["receiving", ended("lost"), null],
  ])("a %s transfer in %j asks %s", (role, state, prompt) => {
    expect(promptOf(entry(role, state))).toBe(prompt);
    expect(showsRow(entry(role, state))).toBe(prompt === null);
  });

  it("shows the oldest prompt", () => {
    const list = [
      entry("sending", { phase: "waiting" }, "a"),
      entry("receiving", { phase: "waiting" }, "b"),
      entry("sending", comparing, "c"),
    ];
    expect(promptShown(list)?.id).toBe("b");
    expect(promptShown([list[0] as TransferEntry])).toBeNull();
  });
});
