// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES, verbatim } from "#/shared/i18n";
import { CopyButton } from "./copy-button";
import { Notices } from "./notices";
import { PasswordInput } from "./password-input";

const { common } = MESSAGES.en;

describe("@copypaste/ui's controls with words, given the catalogs'", () => {
  it("says whether a copy worked", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<CopyButton label="Copy" value="x" icon={null} />);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("x");
    screen.getByRole("button", { name: common.copied });
  });

  it("says when the clipboard refused a copy", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<CopyButton label="Copy" value="x" icon={null} />);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByRole("button", { name: common.copyFailed });
  });

  it("names the password toggle by what it will do", async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Passphrase" />);
    await user.click(screen.getByRole("button", { name: common.showPassphrase }));
    screen.getByRole("button", { name: common.hidePassphrase });
  });

  it("says each notice's words, and names its close button", () => {
    const { container } = render(
      <Notices
        notices={[{ id: 1, tone: "error", text: verbatim("Upload failed") }]}
        onDismiss={vi.fn()}
      />,
    );
    expect(within(container).getByText("Upload failed")).toBeInstanceOf(HTMLParagraphElement);
    screen.getByRole("button", { name: common.dismiss });
  });
});
