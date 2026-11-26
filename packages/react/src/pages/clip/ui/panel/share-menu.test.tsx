// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { ShareMenu } from "./share-menu";

const URL = "https://example.com/some-clip";

function renderMenu(url = URL) {
  render(
    <LocaleProvider locale="en">
      <ShareMenu url={url} title="some-clip" />
    </LocaleProvider>,
  );
  return userEvent.setup();
}

/** Opens the panel and waits until it holds focus, as it does once it's ready for keys. */
async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Share" }));
  const panel = await screen.findByRole("dialog", { name: "Share this clip" });
  await waitFor(() => expect(panel.contains(document.activeElement)).toBe(true));
  return panel;
}

/** The QR code's drawing: the path of its dark modules. */
const qrPattern = () =>
  screen
    .getByRole("img", { name: "QR code for this clip" })
    .querySelector("path")
    ?.getAttribute("d");

describe("ShareMenu", () => {
  it("draws the link's QR code beside the link and Copy link", async () => {
    const user = renderMenu();
    await openPanel(user);
    const drawn = qrPattern();
    expect(drawn).toMatch(/^M/);
    screen.getByText(URL);
    screen.getByRole("button", { name: "Copy link" });

    cleanup();
    await openPanel(renderMenu(`${URL}-2`));
    expect(qrPattern()).not.toBe(drawn);
  });

  it("encodes at error correction M, which a link of 30 bytes takes past version 2", async () => {
    // At L, 30 bytes fit version 2: 25 modules a side; at M they take version 3, 29. Each draws a
    // module of quiet zone around it, at Ark's 10 units a module.
    await openPanel(renderMenu("https://example.com/abcdefghij"));
    const frame = screen.getByRole("img", { name: "QR code for this clip" }).querySelector("svg");
    expect(frame?.getAttribute("viewBox")).toBe("0 0 310 310");
  });

  it("closes on Escape, with focus back on Share, and on a press outside", async () => {
    const user = renderMenu();
    await openPanel(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Share" }));

    await openPanel(user);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers the system's share sheet only where there is one", async () => {
    const user = renderMenu();
    await openPanel(user);
    expect(screen.queryByRole("button", { name: "Share to an app…" })).toBeNull();
    cleanup();

    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, share });
    const again = renderMenu();
    await openPanel(again);
    await again.click(screen.getByRole("button", { name: "Share to an app…" }));
    expect(share).toHaveBeenCalledWith({ url: URL, title: "some-clip" });
    vi.unstubAllGlobals();
  });
});
