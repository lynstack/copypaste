// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { EDIT_MODE_STORAGE_KEY, useEditMode } from "./use-edit-mode";

afterEach(() => localStorage.clear());

describe("useEditMode", () => {
  it("formats text as it is typed until the person chooses", () => {
    expect(renderHook(() => useEditMode()).result.current.mode).toBe("live");
  });

  it("formats text on the server, which knows no browser's choice", () => {
    localStorage.setItem(EDIT_MODE_STORAGE_KEY, "source");
    const Mode = () => useEditMode().mode;
    expect(renderToString(createElement(Mode))).toBe("live");
  });

  it("shows every page the mode chosen on one, and the pages opened after", () => {
    const first = renderHook(() => useEditMode());
    const second = renderHook(() => useEditMode());
    act(() => first.result.current.choose("source"));
    expect(first.result.current.mode).toBe("source");
    expect(second.result.current.mode).toBe("source");
    expect(localStorage.getItem(EDIT_MODE_STORAGE_KEY)).toBe("source");
    expect(renderHook(() => useEditMode()).result.current.mode).toBe("source");

    act(() => second.result.current.choose("live"));
    expect(first.result.current.mode).toBe("live");
  });
});
