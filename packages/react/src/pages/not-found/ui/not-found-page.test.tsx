// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { setClientConfig } from "#/shared/config";
import { LocaleProvider } from "#/shared/i18n";
import { NotFoundPage } from "./not-found-page";

describe("NotFoundPage", () => {
  it.each([
    ["", "/", "/clip#my-clip"],
    ["/paste", "/paste", "/paste/clip#my-clip"],
  ])(
    "leads home in the app mounted under %j, and names a clip's address there",
    (basePath, home, example) => {
      setClientConfig({ basePath });
      render(
        <LocaleProvider locale="en">
          <NotFoundPage />
        </LocaleProvider>,
      );
      expect(screen.getByRole("link", { name: "Create a clip" }).getAttribute("href")).toBe(home);
      expect(screen.getByText(example, { selector: "code" }).textContent).toBe(example);
    },
  );
});
