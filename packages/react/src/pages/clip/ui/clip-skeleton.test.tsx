// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { ClipSkeleton } from "./clip-skeleton";

/** Renders the static page's skeleton and runs its script, as the browser does before React. */
function renderStaticAt(url: string) {
  window.history.replaceState(null, "", url);
  const { container } = render(
    <LocaleProvider locale="en">
      <ClipSkeleton />
    </LocaleProvider>,
  );
  const script = container.querySelector("script");
  if (!script) throw new Error("no script");
  new Function(script.innerHTML)();
  return screen.getByRole("heading", { level: 1 });
}

describe("ClipSkeleton", () => {
  it("shows the name in the URL before the app knows it, so a long one wraps from the start", () => {
    const heading = renderStaticAt("/clip#A-Long-Clip-Name");
    expect(heading.dataset.name).toBe("a-long-clip-name");
  });

  it.each(["/clip#not_a_name", "/a-clip-name", "/clip#a-clip-name.k1abc"])(
    "keeps the placeholder at %s, which names no clip",
    (url) => {
      const heading = renderStaticAt(url);
      expect(heading.dataset.name).toBeUndefined();
    },
  );

  it("names the clip as text once the app knows it", () => {
    render(
      <LocaleProvider locale="en">
        <ClipSkeleton slug="my-clip" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("#my-clip");
  });
});
