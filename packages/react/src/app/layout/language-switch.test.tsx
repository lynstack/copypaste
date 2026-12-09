// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { forgetPickedLocale, LocaleProvider } from "#/shared/i18n";
import { LanguageChoiceRow, LanguageMenu } from "./language-switch";

afterEach(() => {
  forgetPickedLocale();
  document.cookie = "lang=; max-age=0";
});

const inEnglish = (ui: ReactNode) => render(<LocaleProvider locale="en">{ui}</LocaleProvider>);

describe("LanguageMenu", () => {
  it("shows the language's code, named in full, and offers each language in its own words", async () => {
    const user = userEvent.setup();
    inEnglish(<LanguageMenu />);
    const button = screen.getByRole("button", { name: "EN · Language: English" });
    expect(button.textContent).toBe("EN");
    // Beside its flag, hidden from screen readers.
    expect(button.querySelector("svg[aria-hidden]")?.getAttribute("viewBox")).toBe("0 0 30 20");
    await user.click(button);
    const vietnamese = screen.getByRole("menuitemradio", { name: "Tiếng Việt" });
    expect(vietnamese.querySelector("polygon")).not.toBeNull(); // Vietnam's star
    expect(vietnamese.querySelector("[lang]")?.getAttribute("lang")).toBe("vi");
    expect(
      screen.getByRole("menuitemradio", { name: "English" }).getAttribute("aria-checked"),
    ).toBe("true");
    await user.click(vietnamese);
    await waitFor(() => screen.getByRole("button", { name: "VI · Ngôn ngữ: Tiếng Việt" }));
  });
});

describe("LanguageChoiceRow", () => {
  it("switches the language on a press of another", async () => {
    const user = userEvent.setup();
    inEnglish(<LanguageChoiceRow />);
    const row = screen.getByRole("radiogroup", { name: "Language" });
    expect(row.querySelectorAll("svg[aria-hidden]")).toHaveLength(2);
    await user.click(screen.getByText("Tiếng Việt"));
    await waitFor(() => screen.getByRole("radiogroup", { name: "Ngôn ngữ" }));
  });
});
