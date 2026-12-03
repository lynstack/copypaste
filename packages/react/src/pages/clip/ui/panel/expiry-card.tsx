"use client";

import { useId, useRef, useState } from "react";
import { useSiteLimits } from "#/shared/api";
import { EXTEND_OPTIONS, type Lifetime } from "#/shared/config";
import { useLocale, useMessages } from "#/shared/i18n";
import { Button, ClockIcon, LockIcon, RenewIcon, Reveal, useAnnouncement } from "#/shared/ui";
import { Countdown, remainingTime, useExpiryPhase } from "./countdown";
import { formatExpiry, LifetimeChoice } from "./expiry";

/**
 * The clip's expiry, the one place it shows from `lg` (a phone shows `ExpiryChip` too): the time
 * left and the hour it is deleted at, or that it is kept while in use; time to add, for anyone, on
 * a clip that expires; and for its creator (`canChangeLifetime`), behind Change, a lifetime to
 * pick. Its countdown confirms the expiry when it reaches zero (`onExpire`), and the last minute
 * is announced. Without the site's limits it only shows the expiry.
 */
export function ExpiryCard({
  expiresAt,
  keptDays,
  canChangeLifetime,
  onExtend,
  onLifetime,
  onExpire,
}: {
  expiresAt: string | null;
  /** The days the clip is kept while in use, as the server told them; null before it says. */
  keptDays: number | null;
  canChangeLifetime: boolean;
  onExtend: (minutes: number) => void;
  onLifetime: (lifetime: Lifetime) => void;
  /** Its countdown reached zero: on every tick from then, until the page ends the clip. */
  onExpire: () => void;
}) {
  const m = useMessages();
  const t = m.clip.expiry;
  const limits = useSiteLimits();
  const titleId = useId();
  const choicesId = useId();
  const [changing, setChanging] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const phase = useExpiryPhase(expiresAt);
  useAnnouncement(phase === "soon" ? t.soonAnnouncement : "");
  const changeOffered = canChangeLifetime && limits !== null;

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 id={titleId} className="text-sm text-muted-foreground">
          {m.clip.panel.expiry}
        </h3>
        {changeOffered ? (
          <Button
            ref={toggleRef}
            variant="link"
            size="xs"
            aria-expanded={changing}
            aria-controls={changing ? choicesId : undefined}
            onClick={() => setChanging(!changing)}
          >
            {changing ? t.done : t.change}
          </Button>
        ) : (
          expiresAt !== null && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <LockIcon />
              {t.onlyCreatorChanges}
            </span>
          )
        )}
      </div>
      {expiresAt === null ? (
        <KeptWhileUsed days={keptDays ?? limits?.keptWhileUsedDays ?? null} />
      ) : (
        <TimeLeft expiresAt={expiresAt} onExpire={onExpire} />
      )}
      {expiresAt !== null && limits !== null && (
        <div role="group" aria-label={t.addTime} className="grid grid-cols-3 gap-1.5">
          {EXTEND_OPTIONS.map((minutes) => (
            <Button
              key={minutes}
              variant="secondary"
              size="sm"
              className="font-semibold whitespace-nowrap"
              onClick={() => onExtend(minutes)}
            >
              {m.time.added(minutes)}
            </Button>
          ))}
        </div>
      )}
      {changeOffered && (
        <Reveal open={changing}>
          <div id={choicesId} className="flex flex-col border-t border-border pt-1">
            <LifetimeChoice
              limits={limits}
              kept={expiresAt === null}
              onLifetime={(lifetime) => {
                // Focus first leaves the choices that close with the pick, so they slide shut.
                toggleRef.current?.focus();
                setChanging(false);
                onLifetime(lifetime);
              }}
            />
          </div>
        </Reveal>
      )}
    </section>
  );
}

/** The time left, large, and the hour the clip is deleted at, in the phase's color. */
function TimeLeft({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const t = useMessages().clip.expiry;
  const { locale } = useLocale();
  const phase = useExpiryPhase(expiresAt);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[2.125rem]/tight font-bold tracking-tight">
        <Countdown expiresAt={expiresAt} onExpire={onExpire} />
      </span>
      <span className={remainingTime({ phase, className: "text-sm" })}>
        {phase === "soon" && `${t.soon} · `}
        {t.deletedAt(formatExpiry(expiresAt, locale))}
      </span>
    </div>
  );
}

/** A clip kept while in use, and after how many idle days it is deleted, once known. */
function KeptWhileUsed({ days }: { days: number | null }) {
  const m = useMessages();
  return (
    <>
      <div className="flex items-center gap-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-xl text-primary">
          <RenewIcon />
        </span>
        <span className="text-lg/tight font-semibold">{m.clipCommon.keptWhileUsed}</span>
      </div>
      {days !== null && (
        <p className="flex items-center gap-2 rounded-lg bg-background px-3 py-2 text-xs text-muted-foreground">
          <ClockIcon />
          {m.clip.expiry.keptWhileUsedHint(days)}
        </p>
      )}
    </>
  );
}

const ignoreExpiry = () => {};

/**
 * The expiry on a phone, where the panel is a sheet: the time left in its phase's color, or that
 * the clip is kept, as a button that opens the sheet. `ExpiryCard`'s countdown confirms the expiry.
 */
export function ExpiryChip({
  expiresAt,
  onOpen,
}: {
  expiresAt: string | null;
  onOpen: () => void;
}) {
  const m = useMessages();
  const phase = useExpiryPhase(expiresAt);
  return (
    <Button variant="secondary" size="chip" shape="pill" onClick={onOpen}>
      <span className="sr-only">{m.clip.panel.expiry} </span>
      {expiresAt === null ? (
        <>
          <RenewIcon />
          {m.clipCommon.keptWhileUsed}
        </>
      ) : (
        <span className={remainingTime({ phase, className: "flex items-center gap-1.5" })}>
          <ClockIcon />
          <Countdown expiresAt={expiresAt} onExpire={ignoreExpiry} />
        </span>
      )}
    </Button>
  );
}
