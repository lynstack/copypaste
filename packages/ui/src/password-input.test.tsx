// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordInput } from "./password-input.tsx";

describe("PasswordInput", () => {
  it("is named by its label, which its placeholder shows in its place", () => {
    render(
      <PasswordInput
        label="Passphrase"
        placeholder="Passphrase"
        showLabel="Show"
        hideLabel="Hide"
      />,
    );
    expect(screen.getByLabelText("Passphrase")).toBe(screen.getByPlaceholderText("Passphrase"));
    expect(screen.getByText("Passphrase").className).toContain("sr-only");
  });
});
