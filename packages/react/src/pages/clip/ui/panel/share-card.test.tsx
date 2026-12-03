// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ShareCard } from "./share-card";

const URL = "https://copy.example/clip#ab12";

describe("ShareCard", () => {
  it("shows the link, copies it, and gives its QR code behind a button", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<ShareCard url={URL} title="ab12" />);
    const card = within(screen.getByRole("region", { name: "Share" }));
    card.getByText(URL);
    await user.click(card.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL);
    expect(screen.queryByRole("img", { name: "QR code for this clip" })).toBeNull();
    await user.click(card.getByRole("button", { name: "Scan to open on another device" }));
    await screen.findByRole("img", { name: "QR code for this clip" });
  });
});
