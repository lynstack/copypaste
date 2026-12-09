// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HolderLinkControl } from "./holder-link-control";

describe("HolderLinkControl", () => {
  it("keeps focus on a change while it is made, asking it once however often it is pressed", async () => {
    const user = userEvent.setup();
    let finish: (made: boolean) => void = () => {};
    const onTurnOff = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(
      <HolderLinkControl
        kind="read"
        state={{ phase: "shown", links: [{ linkId: "l1", url: "https://site.test/clip#.r1x" }] }}
        error={null}
        canManage
        room={false}
        maxLinks={1}
        waitingLost={0}
        onGive={vi.fn()}
        onGiveAnew={vi.fn()}
        onTurnOff={onTurnOff}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Turn off" }));
    const turnOff = screen.getByRole("button", { name: "Turn off" });
    await user.click(turnOff);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(turnOff);
    expect(onTurnOff).toHaveBeenCalledExactlyOnceWith("l1");
    expect(document.activeElement).toBe(turnOff);
    await act(async () => finish(true));
  });
});
