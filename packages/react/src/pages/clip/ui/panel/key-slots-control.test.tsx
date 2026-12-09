// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { KeySlotsControl } from "./key-slots-control";

/** The control of a clip opening by a passphrase and a secret link, its changes spied on. */
function control() {
  const changes = {
    onSetPassphrase: vi.fn(async () => true),
    onChangePassphrase: vi.fn(async () => true),
    onRemovePassphrase: vi.fn(async () => true),
    onAddLink: vi.fn(async () => true),
    onRevokeLink: vi.fn(async () => true as const),
  };
  render(<KeySlotsControl hasPassphrase hasLink keepsPassphrase {...changes} />);
  return { ...changes, user: userEvent.setup() };
}

const opensWith = () => within(screen.getByRole("group", { name: "Opens with" }));

describe("KeySlotsControl", () => {
  it("opens a confirm under its way, taking focus, its line's buttons gone meanwhile", async () => {
    const { user, onRemovePassphrase } = control();
    await user.click(opensWith().getByRole("button", { name: "Remove" }));
    expect(opensWith().queryByRole("button", { name: "Change" })).toBeNull();
    const confirm = screen.getByRole("button", { name: "Remove" });
    expect(document.activeElement).toBe(confirm);
    await user.click(confirm);
    expect(onRemovePassphrase).toHaveBeenCalledOnce();
  });

  it("keeps focus on a confirm while its change is made, asking it once", async () => {
    const { user, onRemovePassphrase } = control();
    let finish: (made: boolean) => void = () => {};
    onRemovePassphrase.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await user.click(opensWith().getByRole("button", { name: "Remove" }));
    const confirm = screen.getByRole("button", { name: "Remove" });
    await user.click(confirm);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(confirm);
    expect(onRemovePassphrase).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(confirm);
    await act(async () => finish(false));
  });

  it("gives focus back to the button that opened a confirm once it is canceled", async () => {
    const { user } = control();
    await user.click(opensWith().getByRole("button", { name: "Revoke" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(opensWith().getByRole("button", { name: "Revoke" })),
    );
  });

  it("opens the passphrase's form under its line, keeping the link's line as it is", async () => {
    const { user, onChangePassphrase } = control();
    await user.click(opensWith().getByRole("button", { name: "Change" }));
    opensWith().getByRole("button", { name: "Revoke" });
    await user.type(screen.getByPlaceholderText("Passphrase"), "new one{Enter}");
    expect(onChangePassphrase).toHaveBeenCalledWith("new one");
  });
});
