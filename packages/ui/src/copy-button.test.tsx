// @vitest-environment jsdom
import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { CopyButton, CopySplitButton } from "./copy-button.tsx";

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
        icon={CopyIcon}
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
        icon={CopyIcon}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    await screen.findByRole("button", { name: "Couldn't copy" });
  });

  it.each(["default", "xs"] as const)(
    "draws its icon at its size (%s), then a check once it copied",
    async (size) => {
      const user = userEvent.setup();
      const { container } = render(
        <CopyButton
          label="Copy"
          value="x"
          copiedLabel="Copied"
          failedLabel="Couldn't copy"
          icon={CopyIcon}
          size={size}
        />,
      );
      const shapes = () => container.querySelector("svg")?.innerHTML;
      const drawn = (icon: ReactElement) => render(icon).container.querySelector("svg")?.innerHTML;
      expect(shapes()).toBe(drawn(<CopyIcon />));
      expect(container.querySelector("svg")?.getAttribute("class")).toBe(
        size === "xs" ? "size-3.5" : null,
      );
      await user.click(screen.getByRole("button", { name: "Copy" }));
      expect(shapes()).toBe(drawn(<CheckIcon />));
    },
  );

  it.each([
    ["copied", 1500, () => Promise.resolve(), "Copied"],
    ["refused", 4000, () => Promise.reject(new Error("denied")), "Couldn't copy"],
  ])("shows it %s for %i ms, then its label again", async (_case, ms, writes, said) => {
    vi.useFakeTimers();
    // jsdom has no clipboard; user-event lends one only to the tests that set it up.
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(writes) } });
    render(
      <CopyButton
        label="Copy link"
        value="x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={CopyIcon}
      />,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy link" })));
    act(() => vi.advanceTimersByTime(ms - 1));
    screen.getByRole("button", { name: said });
    act(() => vi.advanceTimersByTime(1));
    screen.getByRole("button", { name: "Copy link" });
  });

  it("keeps its name and result for screen readers when the label shows only from xl", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(
      <CopyButton
        label="Copy text"
        value="x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={CopyIcon}
        labelShown="from-xl"
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    const result = screen.getByRole("button", { name: "Copied" }).querySelector("[aria-live]");
    expect(result?.className).toContain("max-xl:sr-only");
  });
});

describe("CopySplitButton", () => {
  it("copies from its first button, and opens more from its second", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(
      <CopySplitButton
        label="Copy link"
        value="https://example.test/x"
        copiedLabel="Copied"
        failedLabel="Couldn't copy"
        icon={CopyIcon}
        moreLabel="More ways to share"
        more={(button) => <div data-testid="more">{button}</div>}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("https://example.test/x");
    screen.getByRole("button", { name: "Copied" });
    const more = screen.getByRole("button", { name: "More ways to share" });
    expect(screen.getByTestId("more").contains(more)).toBe(true);
  });
});
