// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { BurnToggle } from "./burn-toggle";

const burnSwitch = () => screen.getByRole<HTMLInputElement>("switch", { name: /burn after read/i });

describe("BurnToggle", () => {
  it("is a switch named for what it does, with what that means tied to it", () => {
    render(<BurnToggle on={false} onToggle={vi.fn()} />);
    expect(burnSwitch().checked).toBe(false);
    const hint = screen.getByText(/deleted the first time someone else opens it/i);
    expect(burnSwitch().getAttribute("aria-describedby")).toBe(hint.id);
  });

  it("shows when it is on", () => {
    render(<BurnToggle on onToggle={vi.fn()} />);
    expect(burnSwitch().checked).toBe(true);
  });

  it("toggles on click and on Space", async () => {
    const user = userEvent.setup();
    function Toggled() {
      const [on, setOn] = useState(false);
      return <BurnToggle on={on} onToggle={() => setOn((v) => !v)} />;
    }
    render(<Toggled />);
    await user.click(burnSwitch());
    expect(burnSwitch().checked).toBe(true);
    burnSwitch().focus();
    await user.keyboard(" ");
    expect(burnSwitch().checked).toBe(false);
  });
});
