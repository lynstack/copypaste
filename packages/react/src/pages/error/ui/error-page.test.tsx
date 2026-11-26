// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { ErrorPage } from "./error-page";

describe("ErrorPage", () => {
  it("says something went wrong, retries on request, and offers a way home", () => {
    const retry = vi.fn();
    render(
      <LocaleProvider locale="en">
        <ErrorPage error={new Error("render failed")} retry={retry} />
      </LocaleProvider>,
    );
    screen.getByRole("heading", { name: "Something went wrong" });
    screen.getByText("Try again. If it keeps happening, reload the page.");
    act(() => screen.getByRole("button", { name: "Try again" }).click());
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Create a clip" }).getAttribute("href")).toBe("/");
  });

  it.each([
    { source: undefined, reported: "page" },
    { source: "root", reported: "root" },
  ] as const)("reports the error it shows once, as from $reported", ({ source, reported }) => {
    const reports: ClientErrorReport[] = [];
    setClientErrorReporter((report) => reports.push(report));
    const error = Object.assign(new TypeError("render failed"), { digest: "123" });
    try {
      const page = () => (
        <LocaleProvider locale="en">
          <ErrorPage error={error} retry={vi.fn()} {...(source ? { source } : {})} />
        </LocaleProvider>
      );
      const { rerender } = render(page());
      rerender(page());
    } finally {
      setClientErrorReporter(null);
    }
    expect(reports.map((report) => [report.source, report["react.error.digest"]])).toEqual([
      [reported, "123"],
    ]);
  });
});
