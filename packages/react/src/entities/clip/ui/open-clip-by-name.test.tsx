// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { setClientConfig, SHORT_SLUG_WARNING_LENGTH } from "#/shared/config";
import { useRouter } from "#/shared/navigation";
import { OVERLAY_LAYER } from "#/shared/ui";
import { OpenClipByName, type OpenClipLayout } from "./open-clip-by-name";

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);

/** Each layout's field, by the name it is given there. */
const FIELD_NAME: Record<OpenClipLayout, string> = {
  row: "Have a clip name?",
  header: "Open a clip by name",
  stacked: "Open a clip by name",
};
const LAYOUTS = Object.keys(FIELD_NAME) as OpenClipLayout[];

function openField(layout: OpenClipLayout = "row", onOpened?: () => void) {
  render(<OpenClipByName layout={layout} onOpened={onOpened} />);
  const field = screen.getByRole("textbox", { name: FIELD_NAME[layout] });
  const description = () => document.getElementById(field.getAttribute("aria-describedby") ?? "");
  return { field, description };
}

describe("OpenClipByName", () => {
  it.each(LAYOUTS)("in the %s layout, is named and described", (layout) => {
    const { description } = openField(layout);
    expect(description()?.textContent).toBe(
      "Letters, numbers and dashes. If the clip doesn't exist yet, you'll create it.",
    );
  });

  it("floats the header's hint above the page's own positioned content", () => {
    const { description } = openField("header");
    expect(description()?.classList.contains(OVERLAY_LAYER)).toBe(true);
  });

  it("describes the name typed through the field, never announcing each key", () => {
    const { field, description } = openField();
    fireEvent.change(field, { target: { value: "a" } });

    expect(description()?.textContent).toMatch(/^Opens \/clip#a\. Short names/);
    expect(description()?.closest("[aria-live]")).toBeNull();
    fireEvent.change(field, { target: { value: "a-longer-name" } });
    expect(description()?.textContent).toBe("Opens /clip#a-longer-name");
  });

  it("warns of a name anyone could guess up to the shortest length it doesn't", () => {
    const { field, description } = openField();
    const shortest = "a".repeat(SHORT_SLUG_WARNING_LENGTH);
    fireEvent.change(field, { target: { value: shortest.slice(1) } });
    expect(description()?.textContent).toContain("Short names");
    fireEvent.change(field, { target: { value: shortest } });
    expect(description()?.textContent).toBe(`Opens /clip#${shortest}`);
  });

  it.each(LAYOUTS.filter((layout) => layout !== "header"))(
    "in the %s layout, has a button that works only for a name it can open",
    (layout) => {
      const { field } = openField(layout);
      const button = screen.getByRole<HTMLButtonElement>("button", { name: "Open" });
      expect(button.disabled).toBe(true);
      fireEvent.change(field, { target: { value: "???" } });
      expect(button.disabled).toBe(true);
      fireEvent.change(field, { target: { value: "fine-name" } });
      expect(button.disabled).toBe(false);
    },
  );

  it("in the header, has no button: Enter opens the name", () => {
    openField("header");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["???", "fine-name"])("never lets the browser submit the form, given %j", (name) => {
    const { field } = openField();
    fireEvent.change(field, { target: { value: name } });
    // `fireEvent` returns false for an event whose default was prevented.
    expect(fireEvent.submit(field)).toBe(false);
  });

  it("marks a name it can't open as invalid, and a valid one or none as not", () => {
    const { field, description } = openField();
    expect(field.getAttribute("aria-invalid")).toBe("false");
    fireEvent.change(field, { target: { value: "???" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(description()?.textContent).toBe("Use letters, numbers and dashes.");
    fireEvent.submit(field);
    expect(useRouter().push).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "fine-name" } });
    expect(field.getAttribute("aria-invalid")).toBe("false");
  });

  it.each([
    ["", "/clip#fine-name"],
    ["/paste", "/paste/clip#fine-name"],
  ])("opens the clip among the app's pages mounted under %j", (basePath, page) => {
    setClientConfig({ basePath });
    const { field } = openField();
    fireEvent.change(field, { target: { value: "Fine Name" } });
    fireEvent.submit(field);
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith(page);
  });

  it("opens the name typed before the page's scripts ran", () => {
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<OpenClipByName layout="row" />);
    screen.getByRole<HTMLInputElement>("textbox").value = "typed-early";
    render(<OpenClipByName layout="row" />, { container, hydrate: true });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith("/clip#typed-early");
  });

  it("empties the field and tells its caller once it opened a clip", () => {
    const onOpened = vi.fn();
    const { field } = openField("stacked", onOpened);
    fireEvent.change(field, { target: { value: "fine-name" } });
    fireEvent.submit(field);
    expect(onOpened).toHaveBeenCalledOnce();
    expect((field as HTMLInputElement).value).toBe("");
  });
});
