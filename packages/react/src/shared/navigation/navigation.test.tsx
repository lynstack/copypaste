// @vitest-environment jsdom
import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { Link, NavigationProvider, useRouter, type Navigation } from "./navigation";

describe("navigation", () => {
  it("is the browser's without a host's: plain anchors, and a page load for each move", () => {
    render(
      <Link href="/a" className="c">
        go
      </Link>,
    );
    const link = screen.getByRole("link", { name: "go" });
    expect(link.getAttribute("href")).toBe("/a");
    expect(link.className).toBe("c");
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const { result } = renderHook(() => useRouter());
    result.current.push("/b");
    result.current.prefetch("/c");
    expect(assign).toHaveBeenCalledExactlyOnceWith("/b");
  });

  it("is the host's below its provider", () => {
    const router = { push: vi.fn(), prefetch: vi.fn() };
    const host: Navigation = {
      useRouter: () => router,
      Link: ({ href, children }) => <button data-href={href}>{children}</button>,
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NavigationProvider navigation={host}>{children}</NavigationProvider>
    );
    render(<Link href="/a">go</Link>, { wrapper });
    expect(screen.getByRole("button", { name: "go" }).dataset.href).toBe("/a");
    expect(renderHook(() => useRouter(), { wrapper }).result.current).toBe(router);
  });
});
