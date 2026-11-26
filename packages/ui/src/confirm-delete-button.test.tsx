// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CONFIRM_ARMED_MS, ConfirmDeleteButton } from "./confirm-delete-button.tsx";

describe("ConfirmDeleteButton", () => {
  it("needs a second click to confirm", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDeleteButton
        label="Delete clip"
        confirmLabel="Confirm delete"
        onConfirm={onConfirm}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("disarms itself after a few seconds", () => {
    vi.useFakeTimers();
    render(
      <ConfirmDeleteButton label="Delete clip" confirmLabel="Confirm delete" onConfirm={vi.fn()} />,
    );
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button").textContent).toBe("Confirm delete");
    act(() => vi.advanceTimersByTime(CONFIRM_ARMED_MS - 1));
    expect(screen.getByRole("button").textContent).toBe("Confirm delete");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("button").textContent).toBe("Delete clip");
    vi.useRealTimers();
  });
});
