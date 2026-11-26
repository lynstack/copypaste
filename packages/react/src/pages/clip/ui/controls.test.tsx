// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LockedDraftBanner, LockedDraftStatus, SaveIndicator } from "./controls";

describe("LockedDraftBanner", () => {
  const show = () =>
    render(<LockedDraftBanner shown onUnlock={async () => false} onDiscard={vi.fn()} />);

  it("is a region named by what it says, not an alert holding a form", () => {
    show();
    expect(screen.queryByRole("alert")).toBeNull();
    screen.getByRole("region", { name: /encrypted with an earlier passphrase/ });
  });

  it("renders nothing while not shown, so a status screen's room for banners stays hidden", () => {
    const { container } = render(
      <LockedDraftBanner shown={false} onUnlock={async () => false} onDiscard={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("asks for the earlier passphrase in a field of its own that no password manager fills", () => {
    show();
    expect(screen.getByLabelText("Earlier passphrase").getAttribute("autocomplete")).toBe("off");
  });
});

describe("LockedDraftStatus", () => {
  it("tells screen readers when the banner shows, through a status there before it", () => {
    const { rerender } = render(<LockedDraftStatus shown={false} />);
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(<LockedDraftStatus shown />);
    expect(screen.getByRole("status").textContent).toMatch(/encrypted with an earlier passphrase/);
  });
});

describe("SaveIndicator", () => {
  it("announces only outcomes, not every keystroke", () => {
    const { rerender } = render(
      <SaveIndicator state="pending" tooLarge={false} onRetry={vi.fn()} />,
    );
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(<SaveIndicator state="saved" tooLarge={false} onRetry={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("Saved");
  });

  it("offers a retry when saving failed", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<SaveIndicator state="error" tooLarge={false} onRetry={onRetry} />);
    expect(screen.getByRole("status").textContent).toBe("Not saved");
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says text too large isn't saved, with nothing to retry", () => {
    render(<SaveIndicator state="idle" tooLarge onRetry={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("Not saved: the text is too large");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
