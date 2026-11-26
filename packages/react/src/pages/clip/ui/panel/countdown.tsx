"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffect, useState } from "react";
import { useLocale, useMessages, type Messages } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";

export const remainingTime = cva({
  base: "font-mono tabular-nums",
  variants: { soon: { true: "text-destructive", false: "" } },
});

/**
 * How close to expiring a clip is "expiring soon": the countdown turns red, and it is announced.
 */
export const SOON_MS = 60_000;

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
 * Ticks down to `expiresAt` on the server's clock. `onExpire` fires on every tick from zero on,
 * so unmount it then or ignore the repeats.
 */
export function Countdown({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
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
      className={remainingTime({ soon: remaining < SOON_MS })}
      title={new Date(expiresAt).toLocaleString(locale)}
    >
      {formatRemaining(remaining, m)}
    </span>
  );
}
