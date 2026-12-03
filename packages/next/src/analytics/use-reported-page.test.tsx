// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useReportedPage } from "./use-reported-page";

vi.mock("next/navigation", () => ({ usePathname: () => "/paste/secret-clip" }));

it("reports a path below the base path that may be a typed clip name as not found", () => {
  const { result } = renderHook(() => useReportedPage("/paste"));
  expect(result.current.path).toBe("/paste/not-found");
  const event = { type: "pageview", url: "https://copy.example/paste/secret-clip?x=1#k" } as const;
  expect(result.current.hideClipName(event)).toEqual({
    type: "pageview",
    url: "https://copy.example/paste/not-found",
  });
});
