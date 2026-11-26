// @vitest-environment jsdom
import { Link, useRouter } from "@copypaste/react/shared/navigation";
import { render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NextNavigation } from "./next-navigation";

it("renders the page's links as Next.js's", () => {
  render(
    <NextNavigation>
      <Link href="/a" className="c">
        go
      </Link>
    </NextNavigation>,
  );
  const link = screen.getByRole("link", { name: "go" });
  expect(link.getAttribute("href")).toBe("/a");
  expect(link.className).toBe("c");
});

it("moves with Next.js's router, which needs its app router mounted", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => renderHook(() => useRouter(), { wrapper: NextNavigation })).toThrow(/app router/i);
});
