// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, siteLimits } from "#/shared/api";
import { serverNow } from "#/shared/lib";
import { NEAR_MS, SOON_MS } from "./countdown";
import { formatExpiry } from "./expiry";
import { ExpiryCard, ExpiryShort } from "./expiry-card";

const inTenMinutes = () => new Date(Date.now() + 10 * 60_000).toISOString();
const KEPT_HINT = "Deleted after 3 days without being opened or edited";

type CardProps = { expiresAt: string | null; keptDays?: number | null; canChangeLifetime: boolean };

/** The card, its handlers spied on, with the test site's limits (which offer keeping) or not. */
async function card({ keptDays = null, ...props }: CardProps, { limits = true } = {}) {
  if (limits) await siteLimits.load();
  const handlers = { onExtend: vi.fn(), onLifetime: vi.fn(), onExpire: vi.fn() };
  const view = render(<ExpiryCard {...props} keptDays={keptDays} {...handlers} />);
  const user = userEvent.setup(vi.isFakeTimers() ? { advanceTimers: vi.advanceTimersByTime } : {});
  return {
    ...handlers,
    ...view,
    user,
    /** Opens the lifetimes to pick, behind Change. */
    openChoices: () => act(() => fireEvent.click(screen.getByRole("button", { name: "Change" }))),
  };
}

describe("ExpiryCard while the tab knows no limits", () => {
  it("only shows when the clip expires, offering nothing", async () => {
    const at = inTenMinutes();
    await card({ expiresAt: at, canChangeLifetime: true }, { limits: false });
    screen.getByText(`deleted at ${formatExpiry(at, "en")}`);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("ExpiryCard's expiry", () => {
  it("says a clip is kept while in use, without days while neither server nor site gave them", async () => {
    await card({ expiresAt: null, keptDays: null, canChangeLifetime: false }, { limits: false });
    screen.getByText("Kept while in use");
    expect(screen.queryByText(/^Deleted after/)).toBeNull();
  });

  it("shows the time left and when the clip is deleted, or that it is kept while in use", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 20, 9, 0) });
    const at = new Date(2026, 10, 20, 9, 14, 58).toISOString();
    await card({ expiresAt: at, canChangeLifetime: false });
    screen.getByText("14:58");
    screen.getByText(`deleted at ${formatExpiry(at, "en")}`);
    cleanup();
    await card({ expiresAt: null, canChangeLifetime: false });
    screen.getByText("Kept while in use");
  });

  it("words a kept clip's own days, which the site may since have changed", async () => {
    await card({ expiresAt: null, keptDays: 30, canChangeLifetime: false });
    screen.getByText("Deleted after 30 days without being opened or edited");
  });

  it("words the site's days while the server hasn't told the clip's", async () => {
    await card({ expiresAt: null, keptDays: null, canChangeLifetime: false });
    screen.getByText(KEPT_HINT);
  });

  it("confirms the expiry when its countdown reaches zero", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T12:00:00.000Z") });
    // On the server's clock, which an earlier load may have set apart from this one.
    const expiresAt = new Date(serverNow() + 2_000).toISOString();
    const { onExpire } = await card({ expiresAt, canChangeLifetime: false }, { limits: false });
    // A tick at a time, as each renders and sets the next one's timer.
    act(() => vi.advanceTimersByTime(1_000));
    act(() => vi.advanceTimersByTime(999));
    expect(onExpire).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onExpire).toHaveBeenCalled();
  });
});

describe("ExpiryCard's phases", () => {
  const NOW = Date.parse("2026-01-01T12:00:00.000Z");
  const at = (ms: number) => new Date(NOW + ms).toISOString();
  const deletedAt = (ms: number) =>
    screen.getByText(new RegExp(`deleted at ${formatExpiry(at(ms), "en")}`));

  it("turns the warning's color exactly NEAR_MS before the expiry", async () => {
    vi.useFakeTimers({ now: NOW });
    await card({ expiresAt: at(2 * NEAR_MS), canChangeLifetime: false });
    act(() => vi.advanceTimersByTime(NEAR_MS - 1));
    expect(deletedAt(2 * NEAR_MS).className).not.toContain("text-warning-foreground");
    act(() => vi.advanceTimersByTime(1));
    expect(deletedAt(2 * NEAR_MS).className).toContain("text-warning-foreground");
  });

  it("says soon exactly SOON_MS before the expiry, and follows a new one", async () => {
    vi.useFakeTimers({ now: NOW });
    const soon = () => screen.queryByText(/^soon · /);
    const handlers = { onExtend: vi.fn(), onLifetime: vi.fn(), onExpire: vi.fn() };
    const shown = (expiresAt: string) => (
      <ExpiryCard expiresAt={expiresAt} keptDays={null} canChangeLifetime={false} {...handlers} />
    );
    const { rerender } = render(shown(at(2 * SOON_MS)));
    act(() => vi.advanceTimersByTime(SOON_MS - 1));
    expect(soon()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(soon()?.className).toContain("text-destructive");
    rerender(shown(at(4 * SOON_MS)));
    expect(soon()).toBeNull();
    act(() => vi.advanceTimersByTime(2 * SOON_MS));
    expect(soon()).not.toBeNull();
  });

  it("announces the last minute once", async () => {
    await card({
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
      canChangeLifetime: false,
    });
    await screen.findByText(/^soon · /);
    // Read through the announcer, which a sheet over the page doesn't hide.
    await waitFor(() =>
      expect(announcedLines("polite")).toEqual(["This clip expires in under a minute."]),
    );
  });
});

describe("ExpiryCard to anyone but the creator", () => {
  it("lets them add time, saying only the creator changes the lifetime", async () => {
    const { user, onExtend } = await card({ expiresAt: inTenMinutes(), canChangeLifetime: false });
    await user.click(screen.getByRole("button", { name: "+1h" }));
    expect(onExtend).toHaveBeenCalledWith(60);
    screen.getByText("Only the creator can change how long it lasts");
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("offers them nothing on a clip kept while in use, saying when it goes", async () => {
    await card({ expiresAt: null, canChangeLifetime: false });
    screen.getByText(KEPT_HINT);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("ExpiryCard to the creator", () => {
  describe.each<[string, string | null, string]>([
    ["that expires", "soon", "Start over, from now"],
    ["kept while in use", null, "Or delete after"],
  ])("of a clip %s", (_, expires, label) => {
    const expiresAt = () => (expires === null ? null : inTenMinutes());

    it("offers, behind Change, each fixed lifetime with the time it would end", async () => {
      vi.useFakeTimers({ now: new Date(2026, 10, 20, 9, 0), toFake: ["Date"] });
      const { openChoices, user, onLifetime } = await card({
        expiresAt: expiresAt(),
        canChangeLifetime: true,
      });
      expect(screen.queryByRole("group", { name: label })).toBeNull();
      await openChoices();
      const group = screen.getByRole("group", { name: label });
      const endsAt = (hour: number, minute: number, day = 20) =>
        `at ${formatExpiry(new Date(2026, 10, day, hour, minute).toISOString(), "en")}`;
      for (const [name, description] of [
        ["30 minutes", endsAt(9, 30)],
        ["2 hours", endsAt(11, 0)],
        ["2 days", endsAt(9, 0, 22)],
      ]) {
        within(group).getByRole("button", { name, description });
      }
      expect(within(group).getAllByRole("button")).toHaveLength(3);
      await user.click(within(group).getByRole("button", { name: "2 hours" }));
      expect(onLifetime).toHaveBeenCalledWith(120);
      expect(screen.queryByText(/only the creator/i)).toBeNull();
    });
  });

  it("closes the lifetimes once one is picked, giving focus back to Change", async () => {
    const { openChoices, user } = await card({
      expiresAt: inTenMinutes(),
      canChangeLifetime: true,
    });
    await openChoices();
    const change = screen.getByRole("button", { name: "Done", expanded: true });
    await user.click(screen.getByRole("button", { name: "2 hours" }));
    expect(screen.queryByRole("group", { name: "Start over, from now" })).toBeNull();
    expect(change.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(change);
  });

  it("lets the creator add time to a clip that expires, and none to one kept", async () => {
    const { user, onExtend } = await card({ expiresAt: inTenMinutes(), canChangeLifetime: true });
    const group = screen.getByRole("group", { name: "Add time" });
    await user.click(within(group).getByRole("button", { name: "+1h" }));
    expect(onExtend).toHaveBeenCalledWith(60);
    cleanup();
    await card({ expiresAt: null, canChangeLifetime: true });
    expect(screen.queryByRole("group", { name: "Add time" })).toBeNull();
  });

  it("shows time to add above the lifetimes", async () => {
    const { openChoices } = await card({ expiresAt: inTenMinutes(), canChangeLifetime: true });
    await openChoices();
    expect(screen.getAllByRole("group")).toEqual([
      screen.getByRole("group", { name: "Add time" }),
      screen.getByRole("group", { name: "Start over, from now" }),
    ]);
  });

  it("renews the time each lifetime would end as each minute starts", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 20, 9, 0, 30) });
    const { openChoices } = await card({ expiresAt: null, keptDays: 3, canChangeLifetime: true });
    await openChoices();
    const endsAt = (minute: number) =>
      `at ${formatExpiry(new Date(2026, 10, 20, 9, minute).toISOString(), "en")}`;
    screen.getByRole("button", { name: "30 minutes", description: endsAt(30) });
    act(() => vi.advanceTimersByTime(29_999));
    screen.getByRole("button", { name: "30 minutes", description: endsAt(30) });
    act(() => vi.advanceTimersByTime(1));
    screen.getByRole("button", { name: "30 minutes", description: endsAt(31) });
  });

  it("lets the creator keep a clip that expires while in use, describing for how long", async () => {
    const { openChoices, user, onLifetime } = await card({
      expiresAt: inTenMinutes(),
      canChangeLifetime: true,
    });
    await openChoices();
    await user.click(
      screen.getByRole("button", { name: "Keep while in use", description: KEPT_HINT }),
    );
    expect(onLifetime).toHaveBeenCalledWith(null);
  });

  it("says when a kept clip is deleted behind a question mark, not on the line", async () => {
    const { openChoices, user } = await card({
      expiresAt: inTenMinutes(),
      canChangeLifetime: true,
    });
    await openChoices();
    // Shown nowhere, read only as the button's description.
    const shown = { ignore: "[hidden], script, style" };
    expect(screen.queryByText(KEPT_HINT, shown)).toBeNull();
    screen.getByRole("button", { name: "Keep while in use", description: KEPT_HINT });
    await user.click(
      screen.getByRole("button", { name: "When a clip kept while in use is deleted" }),
    );
    await screen.findByText(KEPT_HINT, shown);
  });

  it("offers a clip kept while in use no keeping again, which it has", async () => {
    const { openChoices } = await card({ expiresAt: null, keptDays: 30, canChangeLifetime: true });
    await openChoices();
    expect(screen.queryByRole("button", { name: /keep while in use/i })).toBeNull();
    screen.getByText("Deleted after 30 days without being opened or edited");
    expect(screen.queryByText(/no longer offers keeping/i)).toBeNull();
  });

  it("offers keeping only where the site does, warning a kept clip it can't come back", async () => {
    const offered = { ...TEST_SITE_LIMITS, lifetimes: [30, 120], defaultLifetime: 120 };
    vi.mocked(api.siteSettings).mockResolvedValue({ limits: offered });
    const first = await card({ expiresAt: inTenMinutes(), canChangeLifetime: true });
    await first.openChoices();
    screen.getByRole("button", { name: "2 hours" });
    expect(screen.queryByRole("button", { name: /keep while in use/i })).toBeNull();
    expect(screen.queryByText(/no longer offers keeping/i)).toBeNull();
    cleanup();
    const kept = await card({ expiresAt: null, canChangeLifetime: true });
    await kept.openChoices();
    screen.getByText(
      "This site no longer offers keeping clips while in use, so once you pick a lifetime it can't be kept again.",
    );
  });
});

describe("ExpiryShort", () => {
  it.each([
    [NEAR_MS - 1_000, "4:59", true],
    [3 * 60 * 60_000 + 59 * 60_000, "3 hours", false],
    [6 * 24 * 60 * 60_000 + 23 * 60 * 60_000, "6 days", false],
  ])("shows %i ms left as %s, in the warning's color when near", (left, words, near) => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T12:00:00.000Z") });
    render(<ExpiryShort expiresAt={new Date(serverNow() + left).toISOString()} />);
    act(() => vi.advanceTimersByTime(0));
    const shown = screen.getByText(words);
    expect(shown.closest(".text-warning-foreground") !== null).toBe(near);
    // Named for screen readers as the expiry.
    expect(shown.parentElement?.textContent).toBe(`Expiry ${words}`);
  });

  it("stays at zero once past it, and shows a clip kept while in use as its icon, named", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T12:00:00.000Z") });
    const { rerender } = render(
      <ExpiryShort expiresAt={new Date(serverNow() - 1_000).toISOString()} />,
    );
    // The card's countdown, not this one, confirms the expiry.
    screen.getByText("0:00");
    rerender(<ExpiryShort expiresAt={null} />);
    screen.getByRole("img", { name: "Kept while in use" });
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
