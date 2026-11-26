// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  editorField,
  eventually,
  openTab,
  selectIn,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();
afterEach(() => localStorage.clear());

describe("ClipEditor text view", () => {
  const rawButton = () => screen.getByRole("button", { name: "Raw text" });
  const formattedButton = () => screen.getByRole("button", { name: "Formatted" });
  const codeSpans = () =>
    Array.from(document.querySelectorAll(".cm-md-code"), (el) => el.textContent);

  it("shows prose formatted, and every character once the viewer asks for raw text", async () => {
    world.clip = clipFixture({ content: "run `make` now" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("run `make` now"));
    expect(rawButton().getAttribute("aria-pressed")).toBe("false");
    expect(formattedButton().getAttribute("aria-pressed")).toBe("true");
    // A check marks the chosen view, so color isn't its only sign.
    expect([formattedButton().querySelector("svg"), rawButton().querySelector("svg")]).toEqual([
      expect.anything(),
      null,
    ]);
    expect(codeSpans()).toEqual(["make"]);

    await setupUser().click(rawButton());
    expect(rawButton().getAttribute("aria-pressed")).toBe("true");
    expect(formattedButton().getAttribute("aria-pressed")).toBe("false");
    expect(codeSpans()).toEqual([]);
    expect(a.text()).toBe("run `make` now");

    await setupUser().click(formattedButton());
    expect(codeSpans()).toEqual(["make"]);
  });

  it("opens data raw", async () => {
    world.clip = clipFixture({ content: '{"a": "`b`"}' });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe('{"a": "`b`"}'));
    expect(rawButton().getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the clip in the view this device chose last", async () => {
    world.clip = clipFixture({ content: "run `make` now" });
    const first = openTab();
    await eventually(() => expect(first.text()).toBe("run `make` now"));
    await setupUser().click(rawButton());
    first.close();

    const second = openTab();
    await eventually(() => expect(second.text()).toBe("run `make` now"));
    expect(rawButton().getAttribute("aria-pressed")).toBe("true");
  });

  it("offers to open the link the caret is in, naming its site", async () => {
    world.clip = clipFixture({ content: "see [docs](https://docs.a.test/x) now" });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const a = openTab();
    await eventually(() => expect(a.text()).toContain("docs"));
    const field = editorField(document.body);
    act(() => field.focus());
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();

    selectIn(field, 6, 6);
    await setupUser().click(screen.getByRole("button", { name: "Open docs.a.test" }));
    expect(open).toHaveBeenCalledWith("https://docs.a.test/x", "_blank", "noopener,noreferrer");

    selectIn(field, 1, 1);
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
    open.mockRestore();
  });
});
