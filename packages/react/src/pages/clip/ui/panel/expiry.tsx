"use client";

import { HelpIcon } from "@lynstack/gom-react/icons/help";
import { RenewIcon } from "@lynstack/gom-react/icons/renew";
import { type ReactNode, useEffect, useId, useState } from "react";
import { type Lifetime, offersLifetime, type SiteLimits } from "#/shared/config";
import { useLocale, useMessages, type Locale } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import { iconButtonVariants, Popover } from "#/shared/ui";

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

const MINUTE_MS = 60_000;

/** The server's clock, renewed as each minute starts: the times a lifetime would end at. */
function useMinuteClock(): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setTimeout(() => setNow(serverNow()), MINUTE_MS - (now % MINUTE_MS));
    return () => clearTimeout(id);
  }, [now]);
  return now;
}

/** One lifetime to pick, a line of the expiry's choices. */
const LIFETIME_OPTION =
  "flex w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg px-3 py-2 text-left text-sm pointer-coarse:min-h-11 min-h-10 cursor-pointer hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

/**
 * A lifetime to pick: its length, read with `description` (for a fixed one, the time it would
 * end at), which `when` shows at the end of the line where given.
 */
function LifetimeButton({
  label,
  icon,
  when,
  description,
  onClick,
}: {
  label: string;
  icon?: ReactNode;
  when?: string;
  description: string;
  onClick: () => void;
}) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      className={LIFETIME_OPTION}
      aria-describedby={descriptionId}
      onClick={onClick}
    >
      {icon}
      <span className="flex-1 whitespace-nowrap">{label}</span>
      {when && (
        <span aria-hidden className="text-xs text-muted-foreground tabular-nums">
          {when}
        </span>
      )}
      <span id={descriptionId} hidden>
        {description}
      </span>
    </button>
  );
}

/**
 * Keeping a clip that expires while in use, set apart by a dashed edge, with when a kept clip is
 * deleted behind a "?" that opens on a click or a tap, as touch screens have no hover.
 */
function KeepWhileUsedButton({ days, onKeep }: { days: number; onKeep: () => void }) {
  const t = useMessages().clip.expiry;
  return (
    <div className="mt-1.5 flex items-center gap-1 rounded-lg [border-width:1px] border-dashed border-input pr-1.5">
      <LifetimeButton
        icon={<RenewIcon />}
        label={t.keepWhileUsed}
        description={t.keptWhileUsedHint(days)}
        onClick={onKeep}
      />
      <Popover
        label={t.keepWhileUsed}
        trigger={<HelpIcon className="size-3.5" />}
        triggerLabel={t.keptWhileUsedMore}
        triggerClassName={iconButtonVariants({ size: "xs" })}
        align="end"
        className="w-64"
      >
        <p className="p-1.5">{t.keptWhileUsedHint(days)}</p>
      </Popover>
    </div>
  );
}

/**
 * The creator's choice of lifetime: each fixed one the site offers, counted from now, beside the
 * time it would end, and keeping the clip while in use where the site offers it and the clip isn't
 * kept already. On a clip kept where the site no longer offers it, says that a lifetime picked
 * can't be undone.
 */
export function LifetimeChoice({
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
  const { locale } = useLocale();
  const now = useMinuteClock();
  const labelId = useId();
  const fixed = limits.lifetimes.filter((lifetime) => lifetime !== null);
  const keepingOffered = offersLifetime(limits, null);
  const endsAt = (minutes: number) =>
    t.endsAt(formatExpiry(new Date(now + minutes * MINUTE_MS).toISOString(), locale));
  return (
    <>
      <p id={labelId} className="mx-3 mt-2.5 mb-0.5 text-xs font-medium text-muted-foreground">
        {kept ? t.orSetTimer : t.resetTimer}
      </p>
      <div role="group" aria-labelledby={labelId} className="flex flex-col gap-0.5">
        {fixed.map((minutes) => (
          <LifetimeButton
            key={minutes}
            label={m.time.span(minutes)}
            when={endsAt(minutes)}
            description={endsAt(minutes)}
            onClick={() => onLifetime(minutes)}
          />
        ))}
      </div>
      {kept && !keepingOffered && (
        <p className="mt-1.5 px-1 text-xs text-muted-foreground">{t.keepingNoLongerOffered}</p>
      )}
      {!kept && keepingOffered && (
        <KeepWhileUsedButton days={limits.keptWhileUsedDays} onKeep={() => onLifetime(null)} />
      )}
    </>
  );
}
