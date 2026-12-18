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

  it("confirms once however often it is clicked while what it confirmed is in flight", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(
      <ConfirmDeleteButton label="Remove" confirmLabel="Confirm remove" onConfirm={onConfirm} />,
    );

    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Confirm remove" }));
    // Disarmed by the confirm, and out of reach until it is done.
    const waiting = screen.getByRole("button", { name: "Remove" });
    expect(waiting.getAttribute("aria-disabled")).toBe("true");
    await user.click(waiting);
    expect(document.activeElement).toBe(waiting);
    expect(onConfirm).toHaveBeenCalledOnce();

    await act(async () => finish());
    expect(waiting.getAttribute("aria-disabled")).toBeNull();
    // A click after it only arms again.
    await user.click(waiting);
    expect(screen.getByRole("button").textContent).toBe("Confirm remove");
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("disarms once confirmed, though what it confirmed is done at once", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDeleteButton label="Remove" confirmLabel="Confirm remove" onConfirm={onConfirm} />,
    );
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Confirm remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove" }));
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

  it("styles its words as given, read either way", async () => {
    render(
      <ConfirmDeleteButton
        label="Remove"
        confirmLabel="Confirm"
        labelClassName="sr-only"
        onConfirm={() => {}}
      />,
    );
    expect(screen.getByText("Remove").className).toBe("sr-only");
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText("Confirm").className).toBe("sr-only");
  });
});
