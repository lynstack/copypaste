// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteClip } from "./delete-clip";

const ASKED = "Delete for every device?";

describe("DeleteClip", () => {
  it("asks first what deleting does, its confirm focused, and deletes once confirmed", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn(async () => {});
    render(<DeleteClip onDelete={onDelete} />);
    const ask = screen.getByRole("button", { name: "Delete clip" });
    const question = screen.getByRole("group", { hidden: true });
    // Both faces in one place: the question out of reach until asked, then the button.
    expect(question.parentElement).toBe(ask.parentElement);
    expect(question.hasAttribute("inert")).toBe(true);
    await user.click(ask);
    expect(question.hasAttribute("inert")).toBe(false);
    expect(ask.hasAttribute("inert")).toBe(true);
    expect(screen.getByRole("group", { name: ASKED })).toBe(question);
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm.getAttribute("aria-describedby")).toBe(question.getAttribute("aria-labelledby"));
    expect(document.activeElement).toBe(confirm);
    await user.click(confirm);
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("deletes once however often Delete is clicked while the clip is being deleted", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const onDelete = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<DeleteClip onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    const confirm = screen.getByRole("button", { name: "Delete" });
    await user.click(confirm);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    await user.click(cancel);
    await user.click(confirm);
    expect(document.activeElement).toBe(confirm);
    expect(onDelete).toHaveBeenCalledOnce();

    // Not deleted after all: the question stays, to answer again.
    await act(async () => finish());
    expect(confirm.getAttribute("aria-disabled")).toBeNull();
    await user.click(confirm);
    expect(onDelete).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it.each([
    [
      "its Cancel",
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole("button", { name: "Cancel" })),
    ],
    ["Escape", (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}")],
  ])("deletes nothing when canceled by %s, its button taking focus back", async (_, cancel) => {
    const user = userEvent.setup();
    const onDelete = vi.fn(async () => {});
    render(<DeleteClip onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    await cancel(user);
    expect(screen.getByRole("group", { hidden: true }).hasAttribute("inert")).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete clip" })),
    );
  });
});
