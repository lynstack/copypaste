// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, siteLimits } from "#/shared/api";
import { SOON_MS } from "./countdown";
import { ExpiryOptions, ExpiryStatus, formatExpiry } from "./expiry";

const inTenMinutes = () => new Date(Date.now() + 10 * 60_000).toISOString();

/** The options, once the tab knows the test site's limits (which offer keeping clips in use). */
async function options({
  keptDays = null,
  ...props
}: {
  expiresAt: string | null;
  keptDays?: number | null;
  canChangeLifetime: boolean;
}) {
  await siteLimits.load();
  const onExtend = vi.fn();
  const onLifetime = vi.fn();
  render(
    <ExpiryOptions {...props} keptDays={keptDays} onExtend={onExtend} onLifetime={onLifetime} />,
  );
  return { user: userEvent.setup(), onExtend, onLifetime };
}

describe("ExpiryOptions while the tab knows no limits", () => {
  it("shows only when the clip expires, offering nothing yet", () => {
    const expiresAt = inTenMinutes();
    render(
      <ExpiryOptions
        expiresAt={expiresAt}
        keptDays={null}
        canChangeLifetime
        onExtend={vi.fn()}
        onLifetime={vi.fn()}
      />,
    );
    screen.getByText(/^Expires /);
    expect(screen.queryAllByRole("button")).toEqual([]);
    cleanup();
    render(
      <ExpiryOptions
        expiresAt={null}
        keptDays={7}
        canChangeLifetime
        onExtend={vi.fn()}
        onLifetime={vi.fn()}
      />,
    );
    screen.getByText("Kept while in use");
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});

describe("ExpiryOptions on a clip kept while in use", () => {
  it("words its own days, which the site may since have changed", async () => {
    await options({ expiresAt: null, keptDays: 30, canChangeLifetime: false });
    screen.getByText("Deleted after 30 days without being opened or edited");
  });

  it("words the site's days while the server hasn't told the clip's", async () => {
    await options({ expiresAt: null, keptDays: null, canChangeLifetime: false });
    screen.getByText("Deleted after 3 days without being opened or edited");
  });
});

describe("ExpiryStatus", () => {
  it("counts down, or says the clip is kept while in use", async () => {
    render(<ExpiryStatus expiresAt={inTenMinutes()} onExpire={vi.fn()} />);
    screen.getByText(/expires in/i);
    cleanup();
    render(<ExpiryStatus expiresAt={null} onExpire={vi.fn()} />);
    screen.getByText("Kept while in use");
  });

  it("keeps its status region mounted before the last minute, so the warning is announced", async () => {
    render(<ExpiryStatus expiresAt={inTenMinutes()} onExpire={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("warns once in the last minute", async () => {
    render(
      <ExpiryStatus expiresAt={new Date(Date.now() + 30_000).toISOString()} onExpire={vi.fn()} />,
    );
    await screen.findByText(/expires in under a minute/i);
    screen.getByText("· soon");
  });
});

describe("ExpiryStatus's last minute", () => {
  const NOW = Date.parse("2026-01-01T12:00:00.000Z");
  const soon = () => screen.queryByText("· soon");

  it("comes exactly SOON_MS before the expiry, and follows a new one", async () => {
    vi.useFakeTimers({ now: NOW });
    const at = (ms: number) => new Date(NOW + ms).toISOString();
    const { rerender } = render(<ExpiryStatus expiresAt={at(2 * SOON_MS)} onExpire={vi.fn()} />);
    act(() => vi.advanceTimersByTime(SOON_MS - 1));
    expect(soon()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(soon()).not.toBeNull();
    rerender(<ExpiryStatus expiresAt={at(4 * SOON_MS)} onExpire={vi.fn()} />);
    expect(soon()).toBeNull();
    act(() => vi.advanceTimersByTime(2 * SOON_MS));
    expect(soon()).not.toBeNull();
  });
});

describe("formatExpiry", () => {
  it("gives the time alone today, and the day and month on another day", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 20, 9, 0) });
    expect(formatExpiry(new Date(2026, 10, 20, 14, 32).toISOString(), "en")).toBe("02:32 PM");
    expect(formatExpiry(new Date(2026, 10, 21, 14, 32).toISOString(), "en")).toBe(
      "Nov 21, 02:32 PM",
    );
  });
});

describe("ExpiryOptions", () => {
  it("shows when the clip expires and lets anyone else add time", async () => {
    const { user, onExtend } = await options({
      expiresAt: inTenMinutes(),
      canChangeLifetime: false,
    });
    screen.getByText(/expires at/i);
    await user.click(screen.getByRole("button", { name: "+1h" }));
    expect(onExtend).toHaveBeenCalledWith(60);
    screen.getByText("Only the creator can pick a new lifetime or keep this clip while in use.");
  });

  it("offers anyone else no lifetime to pick, nor keeping", async () => {
    await options({ expiresAt: inTenMinutes(), canChangeLifetime: false });
    expect(screen.queryByRole("group", { name: /counting from now/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /keep while in use/i })).toBeNull();
  });

  it("tells anyone else on a clip kept while in use when it goes, offering nothing", async () => {
    await options({ expiresAt: null, canChangeLifetime: false });
    screen.getByText("Kept while in use");
    screen.getByText("Deleted after 3 days without being opened or edited");
    expect(screen.queryByRole("button")).toBeNull();
  });

  describe.each<[string, string | null, string]>([
    ["that expires", "soon", "Expire in, counting from now"],
    ["kept while in use", null, "Make it expire in, counting from now"],
  ])("to the creator of a clip %s", (_, expires, label) => {
    const expiresAt = () => (expires === null ? null : inTenMinutes());

    it("offers each fixed lifetime the site offers, counted from now", async () => {
      const { user, onLifetime } = await options({
        expiresAt: expiresAt(),
        canChangeLifetime: true,
      });
      const group = screen.getByRole("group", { name: label });
      const names = within(group)
        .getAllByRole("button")
        .map((button) => button.textContent);
      // The test site's fixed lifetimes, in the order it offers them.
      expect(names).toEqual(["30 minutes", "2 hours", "2 days"]);
      await user.click(within(group).getByRole("button", { name: "2 hours" }));
      expect(onLifetime).toHaveBeenCalledWith(120);
      expect(screen.queryByText(/only the creator/i)).toBeNull();
    });
  });

  it("lets the creator add time to a clip that expires, and none to one kept", async () => {
    const { user, onExtend } = await options({
      expiresAt: inTenMinutes(),
      canChangeLifetime: true,
    });
    const group = screen.getByRole("group", { name: "Add time" });
    await user.click(within(group).getByRole("button", { name: "+1h" }));
    expect(onExtend).toHaveBeenCalledWith(60);
    cleanup();
    await options({ expiresAt: null, canChangeLifetime: true });
    expect(screen.queryByRole("group", { name: "Add time" })).toBeNull();
  });

  it("puts time to add below the creator's choice, so a pick moves nothing above it", async () => {
    await options({ expiresAt: inTenMinutes(), canChangeLifetime: true });
    expect(screen.getAllByRole("group")).toEqual([
      screen.getByRole("group", { name: "Expire in, counting from now" }),
      screen.getByRole("group", { name: "Add time" }),
    ]);
  });

  it("lets the creator keep a clip that expires while in use, describing for how long", async () => {
    const { user, onLifetime } = await options({
      expiresAt: inTenMinutes(),
      canChangeLifetime: true,
    });
    const keep = screen.getByRole("button", {
      name: "Keep while in use",
      description: "Deleted after 3 days without being opened or edited",
    });
    await user.click(keep);
    expect(onLifetime).toHaveBeenCalledWith(null);
  });

  it("offers a clip kept while in use no keeping again, which it has", async () => {
    await options({ expiresAt: null, keptDays: 30, canChangeLifetime: true });
    expect(screen.queryByRole("button", { name: /keep while in use/i })).toBeNull();
    screen.getByText("Deleted after 30 days without being opened or edited");
    expect(screen.queryByText(/no longer offers keeping/i)).toBeNull();
  });

  it("offers keeping only where the site does, warning a kept clip it can't come back", async () => {
    const offered = { ...TEST_SITE_LIMITS, lifetimes: [30, 120], defaultLifetime: 120 };
    vi.mocked(api.siteSettings).mockResolvedValue({ limits: offered });
    await siteLimits.load();
    const props = { keptDays: 3, canChangeLifetime: true, onExtend: vi.fn(), onLifetime: vi.fn() };
    render(<ExpiryOptions expiresAt={inTenMinutes()} {...props} />);
    screen.getByRole("button", { name: "2 hours" });
    expect(screen.queryByRole("button", { name: /keep while in use/i })).toBeNull();
    expect(screen.queryByText(/no longer offers keeping/i)).toBeNull();
    cleanup();
    render(<ExpiryOptions expiresAt={null} {...props} />);
    screen.getByText(
      "This site no longer offers keeping clips while in use, so once you pick a lifetime it can't be kept again.",
    );
  });
});
