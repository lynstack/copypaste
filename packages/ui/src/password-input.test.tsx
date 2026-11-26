// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PasswordInput } from "./password-input.tsx";

describe("PasswordInput", () => {
  it("hides the password until asked, and hides it again", async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Passphrase" showLabel="Show" hideLabel="Hide" />);
    const input = screen.getByLabelText("Passphrase");
    expect(input.getAttribute("type")).toBe("password");
    await user.click(screen.getByRole("button", { name: "Show", pressed: false }));
    expect(input.getAttribute("type")).toBe("text");
    await user.click(screen.getByRole("button", { name: "Hide", pressed: true }));
    expect(input.getAttribute("type")).toBe("password");
  });
});
