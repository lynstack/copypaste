// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { chooseTheme, THEME_CHOICES, THEME_STORAGE_KEY } from "./theme";
import { DocumentTheme, ThemeChoiceRow, ThemeSwitch } from "./theme-switch";
import { stubLightSystemTheme } from "../../../test/system-theme";

beforeEach(stubLightSystemTheme);

afterEach(() => {
  cleanup();
  chooseTheme("system");
  localStorage.clear();
  document.documentElement.className = "";
});

const renderSwitch = () =>
  render(
    <LocaleProvider locale="vi">
      <ThemeSwitch />
    </LocaleProvider>,
  );

describe("ThemeSwitch", () => {
  it("names the kept choice on its button", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    renderSwitch();
    screen.getByRole("button", { name: "Giao diện: Tối" });
  });

  it("applies a choice at once, keeps it, and closes", async () => {
    const user = userEvent.setup();
    renderSwitch();
    await user.click(screen.getByRole("button", { name: "Giao diện: Theo hệ thống" }));
    const system = screen.getByRole("menuitemradio", { name: "Theo hệ thống" });
    expect(system.getAttribute("aria-checked")).toBe("true");
    await user.click(screen.getByRole("menuitemradio", { name: "Tối" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    screen.getByRole("button", { name: "Giao diện: Tối" });
  });

  it("moves through the choices with the arrow keys, choosing one only with Enter", async () => {
    const user = userEvent.setup();
    renderSwitch();
    await user.click(screen.getByRole("button", { name: /^Giao diện/ }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menu")));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    // Only highlighted: the theme and the menu stay as they were.
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    screen.getByRole("menu");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(THEME_CHOICES[1]);
  });

  it("closes on Escape with focus back on its button", async () => {
    const user = userEvent.setup();
    renderSwitch();
    const button = screen.getByRole("button", { name: /^Giao diện/ });
    await user.click(button);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menu")));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(button);
  });
});

describe("DocumentTheme", () => {
  it("applies the kept theme when it mounts, as after React mounts `<html>` again", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(<DocumentTheme />);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("follows a choice made in another tab", () => {
    render(<DocumentTheme />);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY })));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});

describe("ThemeChoiceRow", () => {
  it("shows the kept choice checked, and applies and keeps another on a press", async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider locale="vi">
        <ThemeChoiceRow />
      </LocaleProvider>,
    );
    const row = screen.getByRole("radiogroup", { name: "Giao diện" });
    // Each choice with its icon, as in the header's menu.
    expect(row.querySelectorAll("svg[aria-hidden]")).toHaveLength(3);
    expect((screen.getByRole("radio", { name: "Theo hệ thống" }) as HTMLInputElement).checked).toBe(
      true,
    );
    await user.click(screen.getByText("Tối"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });
});
