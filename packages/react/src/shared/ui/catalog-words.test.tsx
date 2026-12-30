// @vitest-environment jsdom
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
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
    render(<CopyButton label="Copy" value="x" icon={CopyIcon} />);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("x");
    screen.getByRole("button", { name: common.copied });
  });

  it("says when the clipboard refused a copy", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<CopyButton label="Copy" value="x" icon={CopyIcon} />);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByRole("button", { name: common.copyFailed });
  });

  it("names the password toggle by what it will do", async () => {
    const user = userEvent.setup();
    render(<PasswordInput label="Passphrase" />);
    await user.click(screen.getByRole("button", { name: common.showPassphrase }));
    screen.getByRole("button", { name: common.hidePassphrase });
  });

  it("says each notice's words, and names the toasts' region and buttons", async () => {
    const failed = (id: number) => ({ id, tone: "error" as const, text: verbatim(`Failed ${id}`) });
    render(<Notices notices={[failed(1), failed(2)]} onShown={vi.fn()} />);
    const toasts = within(await screen.findByRole("region", { name: common.notices }));
    await toasts.findByText("Failed 1");
    await toasts.findByText("Failed 2");
    expect(toasts.getAllByRole("button", { name: common.dismiss })).toHaveLength(2);
    toasts.getByRole("button", { name: common.dismissAll });
  });
});
