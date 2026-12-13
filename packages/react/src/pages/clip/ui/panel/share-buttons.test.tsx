// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ShareButtons } from "./share-buttons";

const URL = "https://copy.example/clip#ab12";

describe("ShareButtons", () => {
  it("copies the link, and gives its QR code behind a button", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<ShareButtons url={URL} title="ab12" />);
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL);
    expect(screen.queryByRole("img", { name: "QR code for this clip" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Scan to open on another device" }));
    await screen.findByRole("img", { name: "QR code for this clip" });
  });
});
