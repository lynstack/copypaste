// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EncryptionControl, PassphraseForm } from "./encryption-control";

describe("PassphraseForm", () => {
  it("submits the passphrase", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={onSubmit} />);

    expect((screen.getByRole("button", { name: "Unlock" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await user.type(screen.getByPlaceholderText("Passphrase"), "hunter2{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("hunter2");
    expect(screen.queryByText(/wrong passphrase/i)).toBeNull();
  });

  it("says so when the passphrase is wrong", async () => {
    const user = userEvent.setup();
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={async () => false} />);
    await user.type(screen.getByPlaceholderText("Passphrase"), "nope{Enter}");
    await screen.findByText(/wrong passphrase/i);
  });
});

describe("EncryptionControl", () => {
  it("closes a form that can no longer be used, keeping focus on why, and never reopens it", async () => {
    const user = userEvent.setup();
    const control = (disabledReason: string | null) => (
      <EncryptionControl
        encrypted={false}
        disabledReason={disabledReason}
        onEnable={vi.fn(async () => true)}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />
    );
    const { rerender } = render(control(null));
    await user.click(screen.getByRole("button", { name: "Encrypt with passphrase" }));
    await user.type(screen.getByPlaceholderText("Passphrase"), "half-typ");

    rerender(control("Remove attached files to change encryption"));
    expect(document.activeElement).toBe(
      screen.getByText("Remove attached files to change encryption").closest("[tabindex]"),
    );

    rerender(control(null));
    expect(screen.queryByPlaceholderText("Passphrase")).toBeNull();
    screen.getByRole("button", { name: "Encrypt with passphrase" });

    // Shown again later, with no form closing, it takes no focus.
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(control("Remove attached files to change encryption"));
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the passphrase when the user opens the form, and not before", async () => {
    const user = userEvent.setup();
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={async () => true} />);
    expect(document.activeElement).toBe(document.body); // a page that just loaded keeps focus
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={vi.fn(async () => true)}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    const fields = screen.getAllByPlaceholderText("Passphrase");
    expect(document.activeElement).toBe(fields.at(-1));
  });

  it("cancels its form on Escape, keeping the key from the sheet around it", async () => {
    const user = userEvent.setup();
    const reachedPage = vi.fn();
    document.addEventListener("keydown", reachedPage);
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={vi.fn(async () => true)}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(screen.getByPlaceholderText("Passphrase"), "half typed{Escape}");
    expect(screen.queryByPlaceholderText("Passphrase")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /encrypt with passphrase/i }),
    );
    expect(reachedPage).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Escape" }));
    document.removeEventListener("keydown", reachedPage);
  });

  it("asks for a passphrase before encrypting", async () => {
    const user = userEvent.setup();
    const onEnable = vi.fn(async () => true);
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={onEnable}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(screen.getByPlaceholderText("Passphrase"), "s3cret{Enter}");
    expect(onEnable).toHaveBeenCalledWith("s3cret");
    await screen.findByRole("button", { name: /encrypt with passphrase/i });
  });

  it("offers to remove encryption when the clip is encrypted", async () => {
    const user = userEvent.setup();
    const onDisable = vi.fn(async () => true);
    render(
      <EncryptionControl
        encrypted
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={vi.fn()}
        onDisable={onDisable}
      />,
    );
    await user.click(screen.getByRole("button", { name: /remove encryption/i }));
    expect(onDisable).not.toHaveBeenCalled();
    screen.getByText(/store this clip as plain text/i);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onDisable).toHaveBeenCalledOnce();
  });

  it("keeps the confirmation open when removing fails", async () => {
    const user = userEvent.setup();
    render(
      <EncryptionControl
        encrypted
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={vi.fn()}
        onDisable={async () => false}
      />,
    );
    await user.click(screen.getByRole("button", { name: /remove encryption/i }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    screen.getByText(/store this clip as plain text/i);
  });

  it("disables Remove while the request runs, so it can't be sent twice", async () => {
    const user = userEvent.setup();
    let finish: (done: boolean) => void = () => {};
    const onDisable = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(
      <EncryptionControl
        encrypted
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={vi.fn()}
        onDisable={onDisable}
      />,
    );
    await user.click(screen.getByRole("button", { name: /remove encryption/i }));
    const remove = screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    await user.click(remove);
    expect(remove.disabled).toBe(true);
    await user.click(remove);
    expect(onDisable).toHaveBeenCalledOnce();
    finish(true);
    await screen.findByRole("button", { name: /remove encryption/i });
  });

  it("keeps the passphrase form open when encrypting fails", async () => {
    const user = userEvent.setup();
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={async () => false}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(screen.getByPlaceholderText("Passphrase"), "s3cret{Enter}");
    screen.getByPlaceholderText("Passphrase");
    // A new passphrase can't be wrong; the failure's own message is shown elsewhere.
    expect(screen.queryByText(/wrong passphrase/i)).toBeNull();
    // The button comes back once the attempt has settled.
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Encrypt" }).disabled).toBe(
        false,
      ),
    );
  });

  it("explains why encryption can't change", () => {
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason="Remove attached files to change encryption"
        onEnable={vi.fn()}
        onEnableSecretLink={vi.fn()}
        onDisable={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    screen.getByText(/remove attached files/i);
  });

  it("turns a secret link on once its confirm is agreed to, then shows encryption on", async () => {
    const user = userEvent.setup();
    const onEnableSecretLink = vi.fn(async () => true);
    const control = (encrypted: boolean) => (
      <EncryptionControl
        encrypted={encrypted}
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={onEnableSecretLink}
        onDisable={vi.fn()}
      />
    );
    const { rerender } = render(control(false));
    await user.click(screen.getByRole("button", { name: "Secret link" }));
    screen.getByText(/only its new link opens it/i);
    expect(onEnableSecretLink).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(onEnableSecretLink).toHaveBeenCalledOnce();
    rerender(control(true));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Remove encryption" }),
      ),
    );
    expect(screen.queryByRole("button", { name: "Secret link" })).toBeNull();
  });

  it("cancels the secret link's confirm, turning nothing on and giving its button focus", async () => {
    const user = userEvent.setup();
    const onEnableSecretLink = vi.fn(async () => true);
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={onEnableSecretLink}
        onDisable={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Secret link" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onEnableSecretLink).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Secret link" }));
  });

  it("keeps the secret link's confirm open when turning it on failed", async () => {
    const user = userEvent.setup();
    render(
      <EncryptionControl
        encrypted={false}
        disabledReason={null}
        onEnable={vi.fn()}
        onEnableSecretLink={async () => false}
        onDisable={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Secret link" }));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    screen.getByRole("button", { name: "Turn on" });
  });
});
