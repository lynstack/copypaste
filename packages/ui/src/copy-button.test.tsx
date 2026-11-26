// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button.tsx";

describe("CopyButton", () => {
  it("copies the value and confirms", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(
      <CopyButton
        label="Copy link"
        value="https://example.test/x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={null}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("https://example.test/x");
    screen.getByRole("button", { name: "Copied" });
  });

  it("says so when copying is not allowed", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(
      <CopyButton
        label="Copy link"
        value="x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={null}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    await screen.findByRole("button", { name: "Couldn't copy" });
  });

  it("keeps its name and result for screen readers when the label shows only from sm", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(
      <CopyButton
        label="Copy text"
        value="x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={null}
        labelShown="from-sm"
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    const result = screen.getByRole("button", { name: "Copied" }).querySelector("[aria-live]");
    expect(result?.className).toContain("max-sm:sr-only");
  });
});
