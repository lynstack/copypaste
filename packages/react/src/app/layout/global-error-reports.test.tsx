// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { GlobalErrorPage } from "./global-error-page";
import { stubLightSystemTheme } from "../../../test/system-theme";

it("reports the root layout's error as from the root", () => {
  vi.spyOn(console, "error").mockImplementation(() => {}); // React on <html> inside a <div>
  stubLightSystemTheme();
  const reports: ClientErrorReport[] = [];
  setClientErrorReporter((report) => reports.push(report));
  try {
    render(
      <GlobalErrorPage
        error={new TypeError("layout failed")}
        retry={vi.fn()}
        documentClassName=""
        basePath=""
        defaultLocale="en"
      />,
    );
  } finally {
    setClientErrorReporter(null);
  }
  expect(reports.map((report) => [report.source, report["error.type"]])).toEqual([
    ["root", "TypeError"],
  ]);
});
