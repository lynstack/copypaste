"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffect, useState } from "react";
import { useLocale, useMessages, type Messages } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";

/** How close to expiring a clip is "soon": the countdown turns red, and it is announced. */
export const SOON_MS = 60_000;

/** How close to expiring a clip is "near": the countdown turns the warning's color. */
export const NEAR_MS = 5 * 60_000;

/** How close a clip is to expiring: far, near (`NEAR_MS`) or soon (`SOON_MS`). */
export type ExpiryPhase = "far" | "near" | "soon";

/** The phase of a clip with `remaining` ms left. */
function phaseOf(remaining: number): ExpiryPhase {
  if (remaining < SOON_MS) return "soon";
  return remaining < NEAR_MS ? "near" : "far";
}

/** The countdown's and the expiry's words, in its phase's color. */
export const remainingTime = cva({
  base: "tabular-nums",
  variants: {
    phase: { far: "", near: "text-warning-foreground", soon: "text-destructive" },
  },
});

/**
 * The phase of a clip expiring at `expiresAt` (null: kept while in use, always far), renewed as
 * each threshold passes, and from far again when the expiry changes.
 */
export function useExpiryPhase(expiresAt: string | null): ExpiryPhase {
  const [reached, setReached] = useState<{ at: string; phase: ExpiryPhase } | null>(null);
  useEffect(() => {
    if (expiresAt === null) return;
    const left = new Date(expiresAt).getTime() - serverNow();
    const thresholds: [number, ExpiryPhase][] = [
      [NEAR_MS, "near"],
      [SOON_MS, "soon"],
    ];
    // Both at once for a clip already past them, near first, so it ends soon.
    const timers = thresholds.map(([ms, phase]) =>
      setTimeout(() => setReached({ at: expiresAt, phase }), Math.max(0, left - ms)),
    );
    return () => timers.forEach(clearTimeout);
  }, [expiresAt]);
  return reached !== null && reached.at === expiresAt ? reached.phase : "far";
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const DAY_MS = 24 * HOUR_MS;

/**
 * Ms until the text `formatRemaining` gives for `remaining` changes: just past the next whole
 * unit of the smallest it shows (an hour while days are left, a minute while hours are), else a
 * second.
 */
export function nextTickMs(remaining: number): number {
  if (remaining >= DAY_MS) return (remaining % HOUR_MS) + 1;
  if (remaining > HOUR_MS) return (remaining % MINUTE_MS) + 1;
  return 1000;
}

/** Remaining time as "m:ss", hours and minutes, or days and hours. Negative values read as zero. */
export function formatRemaining(ms: number, m: Messages): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const min = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return m.time.daysHours(d, h);
  if (h > 0) return m.time.hoursMinutes(h, min);
  return `${min}:${String(s).padStart(2, "0")}`;
}

/**
 * Remaining time in its largest unit, for a button with little room: whole days ("6 days"), whole
 * hours ("3 hours"), or under an hour "m:ss". The exact time shows in the expiry's card.
 */
function formatRemainingShort(ms: number, m: Messages): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor(total / 3600);
  if (d > 0) return m.time.span(d * 24 * 60);
  if (h > 0) return m.time.span(h * 60);
  return formatRemaining(ms, m);
}

/**
 * Ticks down to `expiresAt` on the server's clock (`short`: `formatRemainingShort`'s words).
 * `onExpire` fires on every tick from zero on, so unmount it then or ignore the repeats.
 */
export function Countdown({
  expiresAt,
  onExpire,
  short = false,
}: {
  expiresAt: string;
  onExpire: () => void;
  short?: boolean;
}) {
  const m = useMessages();
  const { locale } = useLocale();
  const target = new Date(expiresAt).getTime();
  const [now, setNow] = useState(serverNow);
  const remaining = target - now;

  // Renders only when its text changes: a countdown days long would otherwise render every second.
  useEffect(() => {
    const id = setTimeout(() => setNow(serverNow()), nextTickMs(remaining));
    return () => clearTimeout(id);
  }, [remaining]);

  useEffect(() => {
    if (remaining <= 0) onExpire();
  }, [remaining, onExpire]);

  return (
    <span
      className={remainingTime({ phase: phaseOf(remaining) })}
      title={new Date(expiresAt).toLocaleString(locale)}
    >
      {(short ? formatRemainingShort : formatRemaining)(remaining, m)}
    </span>
  );
}
