// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { useRouter } from "#/shared/navigation";
import { OpenClipForm } from "./open-clip-form";

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);

function openField() {
  render(<OpenClipForm />);
  const field = screen.getByRole("textbox", { name: "Open by name" });
  const description = () => document.getElementById(field.getAttribute("aria-describedby") ?? "");
  return { field, description };
}

describe("OpenClipForm", () => {
  it("describes the name typed through the field, never announcing each key", () => {
    const { field, description } = openField();
    fireEvent.change(field, { target: { value: "a" } });

    expect(description()?.textContent).toMatch(/^Opens \/clip#a\./);
    expect(description()?.closest("[aria-live]")).toBeNull();
  });

  it("marks a name it can't open as invalid, and a valid one or none as not", () => {
    const { field, description } = openField();
    expect(field.getAttribute("aria-invalid")).toBe("false");
    fireEvent.change(field, { target: { value: "???" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(description()?.textContent).toBe("Use letters, numbers and dashes.");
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
});
