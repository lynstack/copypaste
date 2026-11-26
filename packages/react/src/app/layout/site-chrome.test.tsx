// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { setClientConfig } from "#/shared/config";
import { LocaleProvider } from "#/shared/i18n";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { stubLightSystemTheme } from "../../../test/system-theme";

beforeEach(stubLightSystemTheme);

describe("the site's header and footer", () => {
  it("lead home by the site's name and by a new clip, beside the language and theme", () => {
    render(
      <LocaleProvider locale="en">
        <SiteHeader />
        <SiteFooter />
      </LocaleProvider>,
    );
    expect(screen.getByRole("link", { name: "CopyPaste" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "New clip" }).getAttribute("href")).toBe("/");
    screen.getByRole("button", { name: "Tiếng Việt" });
    screen.getByText(
      "Clips are deleted automatically when they expire. Anyone with the link can open a clip.",
    );
    // No address set: nowhere to report abuse is shown.
    expect(screen.queryByText(/abuse/i)).toBeNull();
  });

  it.each([
    ["en", "Report abuse or ask for a takedown:"],
    ["vi", "Báo lạm dụng hoặc yêu cầu gỡ nội dung:"],
  ] as const)(
    "names, in %s, the address abuse is reported to once the site sets one",
    (locale, words) => {
      setClientConfig({ basePath: "", abuseEmail: "abuse@example.org" });
      render(
        <LocaleProvider locale={locale}>
          <SiteFooter />
        </LocaleProvider>,
      );
      const link = screen.getByRole("link", { name: "abuse@example.org" });
      expect(link.getAttribute("href")).toBe("mailto:abuse@example.org");
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" && element.textContent === `${words} abuse@example.org`,
      );
    },
  );
});
