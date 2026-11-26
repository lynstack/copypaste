// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTextView, viewFor } from "./use-text-view";

afterEach(() => localStorage.clear());

describe("viewFor", () => {
  it("formats prose and Markdown", () => {
    expect(viewFor("See you at **noon**, bring the `key`.")).toBe("formatted");
    expect(viewFor("# Notes\n\n- one\n- two")).toBe("formatted");
  });

  it("shows data and code raw", () => {
    expect(viewFor('{"a_b": "*x*"}')).toBe("raw");
    expect(viewFor("import a from 'a';\nexport const b = 1;\nconst c = 2;")).toBe("raw");
  });
});

describe("useTextView", () => {
  const render = (slug: string, text: string) =>
    renderHook(({ text }) => useTextView(slug, text), { initialProps: { text } });

  it("formats a clip that has no text yet", () => {
    expect(render("a", "").result.current.view).toBe("formatted");
  });

  it("suits the first text the clip shows, and keeps to it as the text changes", () => {
    const { result, rerender } = render("a", "");
    rerender({ text: '{"json": true}' });
    expect(result.current.view).toBe("raw");
    rerender({ text: "now prose" });
    expect(result.current.view).toBe("raw");
  });

  it("keeps the viewer's choice for that clip on this device", () => {
    const first = render("a", "prose");
    act(() => first.result.current.choose("raw"));
    expect(first.result.current.view).toBe("raw");
    first.unmount();

    expect(render("a", "prose").result.current.view).toBe("raw");
    expect(render("b", "prose").result.current.view).toBe("formatted");
  });

  it("stores the choice without the clip's name", () => {
    const { result } = render("secret-name", "prose");
    act(() => result.current.choose("raw"));
    const stored = Object.keys(localStorage).map((key) => key + localStorage.getItem(key));
    expect(stored).toHaveLength(1);
    expect(stored.join()).not.toContain("secret-name");
  });

  it("holds the choice for the page when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = render("a", "prose");
    expect(result.current.view).toBe("formatted");
    act(() => result.current.choose("raw"));
    expect(result.current.view).toBe("raw");
  });
});
