// @vitest-environment jsdom
import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { subscribeToLocation } from "./location";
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
    vi.stubGlobal("location", { assign, href: "https://site.test/a", pathname: "/a" });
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
    const { result } = renderHook(() => useRouter(), { wrapper });
    result.current.push("/b");
    result.current.prefetch("/c");
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/b");
    expect(router.prefetch).toHaveBeenCalledExactlyOnceWith("/c");
  });

  it.each([
    { to: "/clip#b", by: "the page", why: "another fragment" },
    { to: "/clip?ref=x#a", by: "the page", why: "another query" },
    { to: "/clip#a", by: "the host", why: "the address shown" },
    { to: "/", by: "the host", why: "another page" },
  ])("moves from /clip#a to $to, $why, by $by", ({ to, by }) => {
    window.history.replaceState(null, "", "/clip#a");
    const push = vi.fn();
    const host: Navigation = {
      useRouter: () => ({ push, prefetch: vi.fn() }),
      Link: () => null,
    };
    const moved = vi.fn();
    onTestFinished(subscribeToLocation(moved));
    const { result } = renderHook(() => useRouter(), {
      wrapper: ({ children }) => (
        <NavigationProvider navigation={host}>{children}</NavigationProvider>
      ),
    });
    result.current.push(to);

    const withinPage = by === "the page";
    expect(push.mock.calls).toEqual(withinPage ? [] : [[to]]);
    expect(moved).toHaveBeenCalledTimes(withinPage ? 1 : 0);
    const { pathname, search, hash } = window.location;
    expect(pathname + search + hash).toBe(withinPage ? to : "/clip#a");
  });
});
