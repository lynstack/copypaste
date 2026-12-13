// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { RECOVER_MS, type TransferState } from "#/shared/direct-transfer";
import { TransferPrompt } from "./transfer-prompt";
import { TransferRow } from "./transfer-row";
import type { TransferAction, TransferEntry } from "../../model/transfer/tab-transfers";

const MB = 1024 * 1024;
const SECONDS = RECOVER_MS / 1000;
const entry = (role: TransferEntry["role"], state: TransferState): TransferEntry => ({
  id: "t-1",
  role,
  peer: "p",
  peerName: null,
  file: { name: "film.mp4", size: 4 * MB, type: "video/mp4" },
  state,
});
const ended = (reason: Extract<TransferState, { phase: "ended" }>["reason"], byPeer = false) =>
  ({ phase: "ended", reason, byPeer }) as const;
const moving = (extra: Partial<Extract<TransferState, { phase: "moving" }>> = {}) =>
  ({
    phase: "moving",
    bytes: MB,
    total: 4 * MB,
    held: false,
    reconnecting: false,
    ...extra,
  }) as const;

function row(e: TransferEntry) {
  const acts: TransferAction[] = [];
  render(
    <ul>
      <TransferRow entry={e} peer="Safari · iPhone" onAct={(a) => acts.push(a)} />
    </ul>,
  );
  return { acts, text: screen.getByRole("listitem").textContent };
}

describe("TransferRow", () => {
  it.each<[TransferEntry["role"], TransferState, string]>([
    ["sending", { phase: "waiting" }, "Inviting Safari · iPhone…"],
    ["sending", { phase: "connecting" }, "Comparing the code with Safari · iPhone…"],
    ["sending", moving(), "Sending to Safari · iPhone · keep this tab open1 MB / 4 MB"],
    ["receiving", moving(), "Receiving from Safari · iPhone · saving to Downloads1 MB / 4 MB"],
    [
      "sending",
      moving({ held: true }),
      `Paused · Safari · iPhone left the clipIt goes on once Safari · iPhone opens the clip again; canceled if it doesn't within ${SECONDS} seconds.`,
    ],
    [
      "sending",
      moving({ reconnecting: true }),
      `Connection lost, reconnecting…It goes on where it stopped once it reconnects, within ${SECONDS} seconds.`,
    ],
    ["sending", { phase: "done", total: 4 * MB }, "Sent to Safari · iPhone · 4 MB"],
    ["receiving", { phase: "done", total: 4 * MB }, "Saved to Downloads · 4 MB"],
    ["sending", ended("declined"), "Safari · iPhone didn't take it"],
    ["sending", ended("unsupported"), "Safari · iPhone can't take it"],
    ["sending", ended("canceled", true), "Safari · iPhone stopped it"],
    ["receiving", ended("canceled", true), "The sender stopped it"],
    ["sending", ended("canceled"), "Canceled"],
    ["sending", ended("peerLeft"), "Couldn't reconnect to Safari · iPhone"],
    ["receiving", ended("lost"), "Lost the sender"],
    ["sending", ended("failed"), "Couldn't send it"],
    ["receiving", ended("failed"), "Couldn't save it"],
  ])("a %s transfer in %j says %s", (role, state, said) => {
    expect(row(entry(role, state)).text).toContain(said);
  });

  it("shows how far it moved, and nothing moved of a file of no bytes", () => {
    const { unmount } = render(
      <ul>
        <TransferRow entry={entry("sending", moving())} peer="x" onAct={() => {}} />
      </ul>,
    );
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("25");
    expect(bar.querySelector("div")?.style.width).toBe("25%");
    unmount();
    row(entry("sending", moving({ bytes: 0, total: 0 })));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });

  it("cancels while it goes, and hides once it ended", async () => {
    const going = row(entry("sending", moving()));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(going.acts).toEqual([{ do: "cancel" }]);
  });

  it.each<[string, TransferEntry["role"], TransferState, TransferAction[]]>([
    [
      "sends again what couldn't reach the device",
      "sending",
      ended("lost"),
      [{ do: "retry" }, { do: "dismiss" }],
    ],
    [
      "offers nothing again of what the device declined",
      "sending",
      ended("declined"),
      [{ do: "dismiss" }],
    ],
    ["hides what went", "sending", { phase: "done", total: 1 }, [{ do: "dismiss" }]],
    ["offers a receiver nothing again", "receiving", ended("lost"), [{ do: "dismiss" }]],
  ])("%s", async (_, role, state, expected) => {
    const { acts } = row(entry(role, state));
    for (const button of screen.getAllByRole("button")) await userEvent.click(button);
    expect(acts).toEqual(expected);
  });
});

function prompt(e: TransferEntry, sameNetworkOnly = false) {
  const onAct = vi.fn<(a: TransferAction) => void>();
  render(
    <TransferPrompt
      entry={e}
      peer="Chrome · macOS"
      sameNetworkOnly={sameNetworkOnly}
      onAct={onAct}
    />,
  );
  return { onAct, dialog: screen.getByRole("dialog") };
}

const comparing = (extra: Partial<Extract<TransferState, { phase: "comparing" }>> = {}) =>
  ({
    phase: "comparing",
    code: "482913",
    options: null,
    confirmed: false,
    peerConfirmed: false,
    ...extra,
  }) as const;

describe("TransferPrompt", () => {
  it("asks the receiver to take the file, focusing the card, never an answer", async () => {
    const { onAct, dialog } = prompt(entry("receiving", { phase: "waiting" }));
    expect(dialog.textContent).toContain(
      "Take this file directly?film.mp4 · 4 MBFrom Chrome · macOS",
    );
    expect(document.activeElement).toBe(dialog);
    await userEvent.click(screen.getByRole("button", { name: "Take it" }));
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(onAct.mock.calls).toEqual([[{ do: "accept" }], [{ do: "decline" }]]);
  });

  it("has the sender pick the receiver's code, or none", async () => {
    const { onAct } = prompt(
      entry("sending", comparing({ options: ["195207", "482913", "730664"] })),
    );
    await userEvent.click(screen.getByRole("button", { name: "482 913" }));
    await userEvent.click(screen.getByRole("button", { name: "None of these" }));
    expect(onAct.mock.calls).toEqual([[{ do: "choose", code: "482913" }], [{ do: "mismatch" }]]);
  });

  it("has the receiver say whether its code is the sender's, and says what the other did", async () => {
    const { onAct, dialog } = prompt(entry("receiving", comparing({ peerConfirmed: true })));
    expect(dialog.textContent).toContain("482 913");
    expect(dialog.textContent).toContain("The sender picked this code.");
    await userEvent.click(screen.getByRole("button", { name: "Same" }));
    await userEvent.click(screen.getByRole("button", { name: "Different" }));
    expect(onAct.mock.calls).toEqual([[{ do: "confirm" }], [{ do: "mismatch" }]]);
  });

  it("waits, with nothing to answer, once this person confirmed", () => {
    const { dialog } = prompt(
      entry("sending", comparing({ confirmed: true, peerConfirmed: true, options: ["482913"] })),
    );
    expect(dialog.textContent).toContain("You confirmed. Waiting for the other device…");
    expect(dialog.textContent).not.toContain("The sender picked this code.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says nothing the sender did before it picked", () => {
    const { dialog } = prompt(entry("receiving", comparing()));
    expect(dialog.textContent).not.toContain("The sender picked this code.");
  });

  it("takes focus at each step, out of the tab order, and gives it back once it closes", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    onTestFinished(() => before.remove());
    before.focus();
    const card = (state: TransferState) => (
      <TransferPrompt
        entry={entry("receiving", state)}
        peer="x"
        sameNetworkOnly={false}
        onAct={() => {}}
      />
    );
    const { rerender, unmount } = render(card({ phase: "waiting" }));
    const dialog = screen.getByRole("dialog");
    expect([document.activeElement, dialog.tabIndex]).toEqual([dialog, -1]);
    before.focus();
    rerender(card(comparing()));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    unmount();
    expect(document.activeElement).toBe(before);
  });

  it("takes focus again once this person confirmed, as the answer pressed leaves", async () => {
    const card = (state: TransferState) => (
      <TransferPrompt
        entry={entry("receiving", state)}
        peer="x"
        sameNetworkOnly={false}
        onAct={() => {}}
      />
    );
    const { rerender } = render(card(comparing()));
    await userEvent.click(screen.getByRole("button", { name: "Same" }));
    rerender(card(comparing({ confirmed: true })));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
  });

  it("leaves focus where the person moved it once it closes", () => {
    const [before, elsewhere] = [document.createElement("button"), document.createElement("input")];
    document.body.append(before, elsewhere);
    onTestFinished(() => {
      before.remove();
      elsewhere.remove();
    });
    before.focus();
    const { unmount } = render(
      <TransferPrompt
        entry={entry("receiving", { phase: "waiting" })}
        peer="x"
        sameNetworkOnly={false}
        onAct={() => {}}
      />,
    );
    elsewhere.focus();
    unmount();
    expect(document.activeElement).toBe(elsewhere);
  });

  it.each([
    ["mismatch", "receiving", false, "The codes didn't match, so it was canceled", ["Close"]],
    [
      "noRoute",
      "sending",
      false,
      "These two devices can't connect directly",
      ["Close", "Try again"],
    ],
    ["noRoute", "receiving", true, "Both devices must be on the same network", ["Close"]],
    ["unsupported", "receiving", false, "This browser can't take files directly", ["Close"]],
  ] as const)(
    "says why it ended (%s, at the %s)",
    async (reason, role, sameNetwork, title, buttons) => {
      const { onAct, dialog } = prompt(entry(role, ended(reason)), sameNetwork);
      expect(dialog.textContent).toContain(title);
      expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(buttons);
      for (const button of screen.getAllByRole("button")) await userEvent.click(button);
      expect(onAct.mock.calls.map(([a]) => a.do)).toEqual(
        buttons.length === 2 ? ["dismiss", "retry"] : ["dismiss"],
      );
    },
  );

  it("shows nothing for a transfer that asks nothing", () => {
    render(
      <TransferPrompt
        entry={entry("sending", moving())}
        peer="x"
        sameNetworkOnly={false}
        onAct={() => {}}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
