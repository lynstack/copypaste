// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ShareButton } from "./share-button.tsx";

const props = { url: "https://copy.example/a", title: "a", label: "Share" };

describe("ShareButton", () => {
  it("renders nothing where the browser has no share sheet", () => {
    vi.stubGlobal("navigator", { ...navigator, share: undefined });
    const { container } = render(<ShareButton {...props} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing on the server, which can't tell, until the browser says it can", () => {
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn() });
    expect(renderToString(<ShareButton {...props} />)).toBe("");
    const { unmount } = render(<ShareButton {...props} />);
    screen.getByRole("button", { name: "Share" });
    unmount();
  });

  it("opens the share sheet with the link and title, and lets a dismissal pass", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Share canceled", "AbortError"));
    vi.stubGlobal("navigator", { ...navigator, share });
    render(<ShareButton {...props} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Share" }));
    expect(share).toHaveBeenCalledExactlyOnceWith({ url: props.url, title: props.title });
  });

  it("shows its icon alone when asked, still named by its label", () => {
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn() });
    render(<ShareButton {...props} iconOnly />);
    const button = screen.getByRole("button", { name: "Share" });
    expect(button.textContent).toBe("");
  });
});
