// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RememberKeyToggle } from "./remember-key-toggle";

describe("RememberKeyToggle", () => {
  it("says what remembering allows, and the rest behind its ? on a click or tap", async () => {
    const user = userEvent.setup();
    render(<RememberKeyToggle on={false} onChange={vi.fn()} />);
    screen.getByText(/for up to \d+ days\. Anyone using this browser can too\.$/);
    expect(screen.queryByText(/removed or changed/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "More about remembering the key" }));
    screen.getByText(/removed or changed\. Turn this off to forget it now\.$/);
  });

  it("toggles from its switch, not from the ?", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RememberKeyToggle on={false} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "More about remembering the key" }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("switch", { name: "Remember on this device" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
