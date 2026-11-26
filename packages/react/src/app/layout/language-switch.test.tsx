// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { forgetPickedLocale, LocaleProvider } from "#/shared/i18n";
import { LanguageSwitch } from "./language-switch";

afterEach(() => {
  forgetPickedLocale();
  document.cookie = "lang=; max-age=0";
});

describe("LanguageSwitch", () => {
  it("offers the other language in its own words, and switches to it", () => {
    render(
      <LocaleProvider locale="en">
        <LanguageSwitch />
      </LocaleProvider>,
    );
    const toVietnamese = screen.getByRole("button", { name: "Tiếng Việt" });
    expect(toVietnamese.getAttribute("lang")).toBe("vi");
    act(() => toVietnamese.click());
    expect(screen.getByRole("button", { name: "English" }).getAttribute("lang")).toBe("en");
  });

  it("shows each language's flag beside its name, hidden from screen readers", () => {
    render(
      <LocaleProvider locale="en">
        <LanguageSwitch />
      </LocaleProvider>,
    );
    const flag = screen.getByRole("button", { name: "Tiếng Việt" }).querySelector("svg");
    expect(flag?.getAttribute("aria-hidden")).toBe("true");
    expect(flag?.querySelector("polygon")).not.toBeNull(); // Vietnam's star
  });
});
