// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { setClientErrorReporter, type ClientErrorReport } from "#/shared/telemetry";
import { ClipScreenBoundary } from "./clip-screen-boundary";

function Broken(): never {
  throw new TypeError("render failed");
}

describe("ClipScreenBoundary", () => {
  it("keeps the words copyable when the screen fails to render", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the caught error
    const user = userEvent.setup();
    render(
      <ClipScreenBoundary text="my unsaved words">
        <Broken />
      </ClipScreenBoundary>,
    );

    screen.getByRole("heading", { name: /something went wrong/i });
    await user.click(screen.getByRole("button", { name: "Copy my text" }));
    expect(await navigator.clipboard.readText()).toBe("my unsaved words");
    screen.getByRole("button", { name: "Try again" });
  });

  it("offers no copy button when there are no words to save", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ClipScreenBoundary text="">
        <Broken />
      </ClipScreenBoundary>,
    );
    expect(screen.queryByRole("button", { name: "Copy my text" })).toBeNull();
  });

  it("sends the error to the host's reporter, never the words", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reports: ClientErrorReport[] = [];
    setClientErrorReporter((report) => reports.push(report));
    try {
      render(
        <ClipScreenBoundary text="my unsaved words">
          <Broken />
        </ClipScreenBoundary>,
      );
    } finally {
      setClientErrorReporter(null);
    }
    expect(reports.map((report) => [report.source, report["error.type"]])).toEqual([
      ["clip-screen", "TypeError"],
    ]);
    expect(JSON.stringify(reports)).not.toContain("my unsaved words");
  });
});
