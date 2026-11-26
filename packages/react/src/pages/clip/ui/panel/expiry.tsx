"use client";

import { cva } from "@lynstack/class-recipe";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useSiteLimits } from "#/shared/api";
import { EXTEND_OPTIONS, type Lifetime, offersLifetime, type SiteLimits } from "#/shared/config";
import { useLocale, useMessages, type Locale } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import { Badge, Button, ClockIcon, RenewIcon } from "#/shared/ui";
import { Countdown, SOON_MS } from "./countdown";

/** "14:32" today, "14:32, 20 Nov" on another day, in the page's language. */
export function formatExpiry(iso: string, locale: Locale): string {
  const at = new Date(iso);
  const sameDay = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
  });
}

/**
 * The expiry in the status line: a countdown that warns in its last minute, or that the clip is
 * kept while in use (`expiresAt` null).
 */
export function ExpiryStatus({
  expiresAt,
  onExpire,
}: {
  expiresAt: string | null;
  onExpire: () => void;
}) {
  const m = useMessages();
  const t = m.clip.expiry;
  const [soonFor, setSoonFor] = useState<string | null>(null);
  const soon = expiresAt !== null && soonFor === expiresAt;

  // Flag the last minute once, so it can be shown and announced.
  useEffect(() => {
    if (!expiresAt) return;
    const delay = new Date(expiresAt).getTime() - SOON_MS - serverNow();
    const id = setTimeout(() => setSoonFor(expiresAt), Math.max(0, delay));
    return () => clearTimeout(id);
  }, [expiresAt]);

  return (
    <Badge variant="muted">
      {expiresAt === null ? (
        <>
          <RenewIcon />
          {m.clipCommon.keptWhileUsed}
        </>
      ) : (
        <>
          <ClockIcon />
          {t.expiresIn}
          <Countdown expiresAt={expiresAt} onExpire={onExpire} />
          {soon && <span className="text-destructive">· {t.soon}</span>}
        </>
      )}
      {/* Always mounted: screen readers may skip a live region inserted along with its text. */}
      <span role="status" className="sr-only">
        {soon && t.soonAnnouncement}
      </span>
    </Badge>
  );
}

/**
 * When the clip expires, and how it may change: anyone adds time to a clip that expires; its
 * creator (`canChangeLifetime`) also picks a lifetime the site offers, counted from now, or keeps
 * it while in use. Only the expiry while the tab knows no limits.
 */
export function ExpiryOptions({
  expiresAt,
  keptDays,
  canChangeLifetime,
  onExtend,
  onLifetime,
}: {
  expiresAt: string | null;
  /** The days the clip is kept while in use, as the server told them; null before it says. */
  keptDays: number | null;
  canChangeLifetime: boolean;
  onExtend: (minutes: number) => void;
  onLifetime: (lifetime: Lifetime) => void;
}) {
  const m = useMessages();
  const t = m.clip.expiry;
  const { locale } = useLocale();
  const kept = expiresAt === null;
  const limits = useSiteLimits();
  const status = kept ? m.clipCommon.keptWhileUsed : t.expiresAt(formatExpiry(expiresAt, locale));
  if (!limits) return <p className="text-sm text-muted-foreground">{status}</p>;
  // Below the creator's choice, so a pick that adds or removes it moves nothing above the tap.
  // Each group holds its parts close, and stands apart from the next.
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground">{status}</p>
        {kept && (
          <p className="text-xs text-muted-foreground">
            {t.keptWhileUsedHint(keptDays ?? limits.keptWhileUsedDays)}
          </p>
        )}
      </div>
      {canChangeLifetime && <LifetimeChoice limits={limits} kept={kept} onLifetime={onLifetime} />}
      {!kept && (
        <div className="flex flex-col gap-1.5">
          <OptionRow label={t.addTime} columns={3}>
            {EXTEND_OPTIONS.map((minutes) => (
              <Button key={minutes} variant="outline" size="sm" onClick={() => onExtend(minutes)}>
                {m.time.added(minutes)}
              </Button>
            ))}
          </OptionRow>
          {!canChangeLifetime && (
            <p className="text-xs text-muted-foreground">{t.onlyCreatorChanges}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** A row of buttons under a label that names them as a group. */
function OptionRow({
  label,
  columns,
  children,
}: {
  label: string;
  columns: 2 | 3;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <p id={labelId} className="text-xs font-medium">
        {label}
      </p>
      <div role="group" aria-labelledby={labelId} className={optionGrid({ columns })}>
        {children}
      </div>
    </div>
  );
}

/** A row's grid: three columns for the time to add, two for the lifetimes. */
export const optionGrid = cva({
  base: "grid gap-1.5",
  variants: { columns: { 2: "grid-cols-2", 3: "grid-cols-3" } },
});

/**
 * The creator's choice of lifetime: each fixed one the site offers, counted from now, and
 * keeping the clip while in use where the site offers it and the clip isn't kept already. On a
 * clip kept where the site no longer offers it, says that a lifetime picked can't be undone.
 */
function LifetimeChoice({
  limits,
  kept,
  onLifetime,
}: {
  limits: SiteLimits;
  kept: boolean;
  onLifetime: (lifetime: Lifetime) => void;
}) {
  const m = useMessages();
  const t = m.clip.expiry;
  const keptHintId = useId();
  const fixed = limits.lifetimes.filter((lifetime) => lifetime !== null);
  const keepingOffered = offersLifetime(limits, null);
  return (
    <div className="flex flex-col gap-1.5">
      <OptionRow label={kept ? t.makeExpireIn : t.lifetimeFromNow} columns={2}>
        {fixed.map((minutes) => (
          <Button key={minutes} variant="outline" size="sm" onClick={() => onLifetime(minutes)}>
            {m.time.span(minutes)}
          </Button>
        ))}
      </OptionRow>
      {kept && !keepingOffered && (
        <p className="text-xs text-muted-foreground">{t.keepingNoLongerOffered}</p>
      )}
      {!kept && keepingOffered && (
        <>
          <Button
            variant="outline"
            className="justify-start"
            aria-describedby={keptHintId}
            onClick={() => onLifetime(null)}
          >
            <RenewIcon />
            {t.keepWhileUsed}
          </Button>
          <p id={keptHintId} className="text-xs text-muted-foreground">
            {t.keptWhileUsedHint(limits.keptWhileUsedDays)}
          </p>
        </>
      )}
    </div>
  );
}
