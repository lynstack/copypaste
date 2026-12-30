// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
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

  it("submits once while its answer is awaited, however often it is sent", async () => {
    const user = userEvent.setup();
    let answer: (opened: boolean) => void = () => {};
    const onSubmit = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={onSubmit} />);
    await user.type(screen.getByPlaceholderText("Passphrase"), "hunter2{Enter}{Enter}");
    const unlock = screen.getByRole("button", { name: "Unlock" });
    await user.click(unlock);
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(unlock);
    await act(async () => answer(true));
  });

  it("says so when the passphrase is wrong", async () => {
    const user = userEvent.setup();
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={async () => false} />);
    await user.type(screen.getByPlaceholderText("Passphrase"), "nope{Enter}");
    await screen.findByText(/wrong passphrase/i, { selector: ":not([data-gom-announcer] *)" });
  });

  it("asks for the clip's passphrase with no advice on a new one, nor an offer to generate", () => {
    render(
      <>
        <p id="why">This clip is encrypted.</p>
        <PassphraseForm
          submitLabel="Unlock"
          purpose="current"
          describedBy="why"
          onSubmit={async () => true}
        />
      </>,
    );
    expect(screen.queryByRole("button", { name: "Generate one" })).toBeNull();
    expect(screen.queryByText(/characters or more/)).toBeNull();
    expect(screen.getByPlaceholderText("Passphrase").getAttribute("aria-describedby")).toBe("why");
  });

  it("describes the clip's passphrase by nothing when nothing says why it is asked", () => {
    render(<PassphraseForm submitLabel="Unlock" purpose="current" onSubmit={async () => true} />);
    expect(screen.getByPlaceholderText("Passphrase").hasAttribute("aria-describedby")).toBe(false);
  });

  it("puts the advice on a new passphrase between its field and the button that submits it", () => {
    render(<PassphraseForm submitLabel="Encrypt" purpose="new" onSubmit={async () => true} />);
    const field = screen.getByPlaceholderText("Passphrase");
    const advice = screen.getByText("Use 15 characters or more.");
    const submit = screen.getByRole("button", { name: "Encrypt" });
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(field.compareDocumentPosition(advice) & FOLLOWING).toBe(FOLLOWING);
    expect(advice.compareDocumentPosition(submit) & FOLLOWING).toBe(FOLLOWING);
  });

  it("describes a new passphrase's field by why it is asked and by the advice on it", () => {
    render(
      <>
        <p id="why">Whoever opens it types a passphrase.</p>
        <PassphraseForm
          submitLabel="Encrypt"
          purpose="new"
          describedBy="why"
          onSubmit={async () => true}
        />
      </>,
    );
    const ids = (
      screen.getByPlaceholderText("Passphrase").getAttribute("aria-describedby") ?? ""
    ).split(" ");
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Whoever opens it types a passphrase.",
      "Use 15 characters or more.",
    ]);
  });

  it("submits the new passphrase it generated, shown in its field", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => true);
    render(<PassphraseForm submitLabel="Encrypt" purpose="new" onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Generate one" }));
    const field = screen.getByPlaceholderText<HTMLInputElement>("Passphrase");
    expect(field.type).toBe("text");
    expect(field.value).toMatch(/^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){4}$/);
    await user.click(screen.getByRole("button", { name: "Encrypt" }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(field.value);
  });
});

describe("EncryptionControl", () => {
  const REASON = "Remove attached files to change encryption";
  const control = (
    disabledReason: string | null,
    onEnable = vi.fn(async () => true),
    onEnableSecretLink = vi.fn(async () => true),
  ) => (
    <EncryptionControl
      disabledReason={disabledReason}
      onEnable={onEnable}
      onEnableSecretLink={onEnableSecretLink}
    />
  );
  const reason = () => screen.getByText(REASON).closest("[tabindex]");

  it("shows both ways at once, taking no focus as the page loads", () => {
    render(control(null));
    screen.getByPlaceholderText("Passphrase");
    screen.getByRole("button", { name: "Encrypt" });
    screen.getByRole("button", { name: "Turn on", description: /full link opens it/ });
    expect(document.activeElement).toBe(document.body);
  });

  it("encrypts under the passphrase typed in its card", async () => {
    const user = userEvent.setup();
    const onEnable = vi.fn(async () => true);
    render(control(null, onEnable));
    await user.type(screen.getByPlaceholderText("Passphrase"), "s3cret{Enter}");
    expect(onEnable).toHaveBeenCalledWith("s3cret");
  });

  it("keeps the passphrase typed when encrypting fails, saying no wrong passphrase", async () => {
    const user = userEvent.setup();
    render(
      control(
        null,
        vi.fn(async () => false),
      ),
    );
    await user.type(screen.getByPlaceholderText("Passphrase"), "s3cret{Enter}");
    expect(screen.getByPlaceholderText<HTMLInputElement>("Passphrase").value).toBe("s3cret");
    // A new passphrase can't be wrong; the failure's own message is shown elsewhere.
    expect(screen.queryByText(/wrong passphrase/i)).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Encrypt" }).getAttribute("aria-disabled"),
      ).toBeNull(),
    );
  });

  it("explains why encryption can't change, offering nothing", () => {
    render(control(REASON));
    expect(screen.queryByRole("button")).toBeNull();
    screen.getByText(REASON);
  });

  it("moves focus from a half-typed passphrase to why, once it can no longer change", async () => {
    const user = userEvent.setup();
    const { rerender } = render(control(null));
    await user.type(screen.getByPlaceholderText("Passphrase"), "half-typ");
    rerender(control(REASON));
    expect(document.activeElement).toBe(reason());
  });

  it("closes the secret link's confirm for good when it can no longer change, focus on why", async () => {
    const user = userEvent.setup();
    const { rerender } = render(control(null));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    rerender(control(REASON));
    expect(document.activeElement).toBe(reason());
    rerender(control(null));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    // Shown again later, with nothing open, it takes no focus.
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(control(REASON));
    expect(document.activeElement).toBe(document.body);
  });

  it("turns a secret link on once its confirm is agreed to", async () => {
    const user = userEvent.setup();
    const onEnableSecretLink = vi.fn(async () => true);
    render(control(null, vi.fn(), onEnableSecretLink));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    screen.getByText(/only its new link opens it/i);
    expect(onEnableSecretLink).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(onEnableSecretLink).toHaveBeenCalledOnce();
  });

  it("keeps focus on the secret link's confirm while it is turned on, asking it once", async () => {
    const user = userEvent.setup();
    let finish: (made: boolean) => void = () => {};
    const onEnableSecretLink = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(control(null, vi.fn(), onEnableSecretLink));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    const confirm = screen.getByRole("button", { name: "Turn on" });
    await user.click(confirm);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(confirm);
    expect(onEnableSecretLink).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(confirm);
    await act(async () => finish(false));
  });

  it("cancels the secret link's confirm, turning nothing on and giving its button focus", async () => {
    const user = userEvent.setup();
    const onEnableSecretLink = vi.fn(async () => true);
    render(control(null, vi.fn(), onEnableSecretLink));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onEnableSecretLink).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Turn on" }));
  });

  it("cancels the secret link's confirm on Escape, keeping the key from the sheet around it", async () => {
    const user = userEvent.setup();
    const reachedPage = vi.fn();
    document.addEventListener("keydown", reachedPage);
    render(control(null));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(reachedPage).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Escape" }));
    document.removeEventListener("keydown", reachedPage);
  });

  it("keeps the secret link's confirm open when turning it on failed", async () => {
    const user = userEvent.setup();
    render(
      control(
        null,
        vi.fn(),
        vi.fn(async () => false),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    screen.getByRole("button", { name: "Cancel" });
  });
});
