// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { RemoveEncryption } from "./remove-encryption";

const BLOCKED = "Remove attached files to change encryption";

describe("RemoveEncryption", () => {
  it("says the server will then store plaintext before it turns encryption off", async () => {
    const user = userEvent.setup();
    const onDisable = vi.fn(async () => true);
    render(<RemoveEncryption disabledReason={null} renewsLinks={false} onDisable={onDisable} />);
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    expect(onDisable).not.toHaveBeenCalled();
    screen.getByText(/store this clip as plain text/i);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onDisable).toHaveBeenCalledOnce();
  });

  it("keeps the confirm open when removing fails", async () => {
    const user = userEvent.setup();
    render(
      <RemoveEncryption disabledReason={null} renewsLinks={false} onDisable={async () => false} />,
    );
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    screen.getByText(/store this clip as plain text/i);
  });

  it("keeps focus on Remove while the request runs, sending it once however often it is pressed", async () => {
    const user = userEvent.setup();
    let finish: (done: boolean) => void = () => {};
    const onDisable = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(<RemoveEncryption disabledReason={null} renewsLinks={false} onDisable={onDisable} />);
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    const remove = screen.getByRole("button", { name: "Remove" });
    await user.click(remove);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(remove);
    expect(document.activeElement).toBe(remove);
    expect(onDisable).toHaveBeenCalledOnce();
    finish(false);
    await waitFor(() => expect(remove.getAttribute("aria-disabled")).toBeNull());
  });

  it("cancels its confirm with focus back on its button", async () => {
    const user = userEvent.setup();
    render(<RemoveEncryption disabledReason={null} renewsLinks={false} onDisable={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove encryption" }));
  });

  it("says first, for a clip holding a read-only link, that the link gets a new one", async () => {
    const user = userEvent.setup();
    render(<RemoveEncryption disabledReason={null} renewsLinks onDisable={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    const confirm = screen.getByRole("group");
    expect(confirm.textContent).toContain(MESSAGES.en.clip.encryption.linksRenewed);
  });

  it("closes its confirm for good when encryption can no longer change, focus going to why", async () => {
    const user = userEvent.setup();
    const control = (reason: string | null) => (
      <RemoveEncryption disabledReason={reason} renewsLinks={false} onDisable={vi.fn()} />
    );
    const { rerender } = render(control(null));
    await user.click(screen.getByRole("button", { name: "Remove encryption" }));
    rerender(control(BLOCKED));
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(BLOCKED).closest("[tabindex]"));

    rerender(control(null));
    expect(screen.queryByText(/store this clip as plain text/i)).toBeNull();
    screen.getByRole("button", { name: "Remove encryption" });
  });
});
