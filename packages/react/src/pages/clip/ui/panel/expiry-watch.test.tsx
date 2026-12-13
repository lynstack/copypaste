// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { render, waitFor } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { serverNow } from "#/shared/lib";
import { ExpiryWatch } from "./expiry-watch";

const NOW = Date.parse("2026-01-01T12:00:00.000Z");

describe("ExpiryWatch", () => {
  it("calls onExpire from the expiry on, on the server's clock, each second", () => {
    vi.useFakeTimers({ now: NOW });
    // On the server's clock, which an earlier load may have set apart from this one.
    const expiresAt = new Date(serverNow() + 2_000).toISOString();
    const onExpire = vi.fn();
    render(<ExpiryWatch expiresAt={expiresAt} onExpire={onExpire} />);
    act(() => vi.advanceTimersByTime(1_999));
    expect(onExpire).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onExpire).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1_000));
    expect(onExpire).toHaveBeenCalledTimes(2);
  });

  it("stops at once when the expiry moves later", () => {
    vi.useFakeTimers({ now: NOW });
    const onExpire = vi.fn();
    const at = (ms: number) => new Date(serverNow() + ms).toISOString();
    const { rerender } = render(<ExpiryWatch expiresAt={at(0)} onExpire={onExpire} />);
    expect(onExpire).toHaveBeenCalledTimes(1);
    rerender(<ExpiryWatch expiresAt={at(60_000)} onExpire={onExpire} />);
    act(() => vi.advanceTimersByTime(59_999));
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("never calls onExpire on a clip kept while in use", () => {
    vi.useFakeTimers({ now: NOW });
    const onExpire = vi.fn();
    render(<ExpiryWatch expiresAt={null} onExpire={onExpire} />);
    act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("announces the last minute once", async () => {
    render(
      <ExpiryWatch expiresAt={new Date(Date.now() + 30_000).toISOString()} onExpire={vi.fn()} />,
    );
    await waitFor(() =>
      expect(announcedLines("polite")).toEqual(["This clip expires in under a minute."]),
    );
  });
});
