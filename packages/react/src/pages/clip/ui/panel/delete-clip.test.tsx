// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteClip } from "./delete-clip";

const ASKED = "Delete this clip from the server? Every device loses it.";

describe("DeleteClip", () => {
  it("asks first what deleting does, its confirm focused, and deletes once confirmed", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<DeleteClip onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    screen.getByText(ASKED);
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", { name: "Confirm delete" });
    expect(document.activeElement).toBe(confirm);
    await user.click(confirm);
    expect(onDelete).toHaveBeenCalledOnce();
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
    const onDelete = vi.fn();
    render(<DeleteClip onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Delete clip" }));
    await cancel(user);
    expect(screen.queryByText(ASKED)).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete clip" })),
    );
  });
});
