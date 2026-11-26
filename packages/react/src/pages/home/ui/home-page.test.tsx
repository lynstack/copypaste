// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetPickedLocale, LocaleProvider, MESSAGES, useLocale } from "#/shared/i18n";
import { HomePage } from "./home-page";

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);

afterEach(() => {
  cleanup();
  forgetPickedLocale();
});

describe("HomePage", () => {
  it("names the tab in the language picked, without a reload", () => {
    let pick: ((locale: "en" | "vi") => void) | undefined;
    function Picker() {
      pick = useLocale().setLocale;
      return null;
    }
    render(
      <LocaleProvider locale="en">
        <Picker />
        <HomePage />
      </LocaleProvider>,
    );
    expect(document.title).toBe(MESSAGES.en.site.title);

    act(() => pick?.("vi"));
    expect(document.title).toBe(MESSAGES.vi.site.title);
  });
});
