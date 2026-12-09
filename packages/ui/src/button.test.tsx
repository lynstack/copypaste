// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button.tsx";

describe("Button", () => {
  it("doesn't submit the form it sits in unless it is a submit button", () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    render(
      <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
        <Button>Plain</Button>
        <Button type="submit">Send</Button>
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Plain" }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("ignores every press while busy, reading as disabled and keeping focus", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const button = (busy: boolean) => (
      <Button busy={busy} onClick={onClick}>
        Save
      </Button>
    );
    const { rerender } = render(button(false));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBeNull();
    await user.click(save);
    expect(onClick).toHaveBeenCalledOnce();

    rerender(button(true));
    expect(save.getAttribute("aria-disabled")).toBe("true");
    await user.click(save);
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(save);

    rerender(button(false));
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("submits no form while busy, pressed or by Enter in a field", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: Event) => e.preventDefault());
    const form = (busy: boolean) => (
      <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
        <input aria-label="Name" />
        <Button type="submit" busy={busy}>
          Send
        </Button>
      </form>
    );
    const { rerender } = render(form(true));
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(form(false));
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("stays disabled for a reason of its own, busy or not", () => {
    render(
      <Button aria-disabled busy={false}>
        Send
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Send" }).getAttribute("aria-disabled")).toBe("true");
  });
});
