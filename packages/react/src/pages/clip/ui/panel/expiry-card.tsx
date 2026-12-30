"use client";

import { cva } from "@lynstack/class-recipe";
import { ClockIcon } from "@lynstack/gom-react/icons/clock";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { RenewIcon } from "@lynstack/gom-react/icons/renew";
import { useId, useRef } from "react";
import { useSiteLimits } from "#/shared/api";
import { EXTEND_OPTIONS, type Lifetime } from "#/shared/config";
import { useLocale, useMessages } from "#/shared/i18n";
import { Button, Reveal } from "#/shared/ui";
import { Countdown, remainingTime, useExpiryPhase } from "./countdown";
import { panelPart } from "./cross-lg";
import { formatExpiry, LifetimeChoice } from "./expiry";
import { draftKey, usePanelDraft } from "./panel-drafts";
import { PANEL_ROW } from "./panel-rows";

/** The card's frame, or none where its container frames it. */
export const expiryCard = cva({
  base: "flex flex-col gap-3",
  variants: { framed: { true: "rounded-2xl border border-border bg-card p-4", false: "" } },
});

/**
 * The clip's expiry, in full: in the settings' sheet below `lg` (the phone's settings button shows
 * its `ExpiryShort`), and from `lg` in the popover of the header's `ExpiryChip` (not `framed`). The
 * time left and the hour it is deleted at, or that it is kept while in use; time to add, for
 * anyone, on a clip that expires; and for its creator (`canChangeLifetime`), behind Change, a
 * lifetime to pick. Without the site's limits it only shows the expiry. `ExpiryWatch` confirms
 * the expiry and announces its last minute, whether this shows or not.
 */
export function ExpiryCard({
  expiresAt,
  keptDays,
  canChangeLifetime,
  onExtend,
  onLifetime,
  framed = true,
}: {
  expiresAt: string | null;
  /** The days the clip is kept while in use, as the server told them; null before it says. */
  keptDays: number | null;
  canChangeLifetime: boolean;
  onExtend: (minutes: number) => void;
  onLifetime: (lifetime: Lifetime) => void;
  /** In a card of its own; false where its container frames it. */
  framed?: boolean;
}) {
  const m = useMessages();
  const t = m.clip.expiry;
  const limits = useSiteLimits();
  const titleId = useId();
  const choicesId = useId();
  const [changing, setChanging] = usePanelDraft(draftKey(PANEL_ROW.expiry, "changing"), false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const changeOffered = canChangeLifetime && limits !== null;

  return (
    <section
      aria-labelledby={titleId}
      className={expiryCard({ framed })}
      {...panelPart(PANEL_ROW.expiry)}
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
              <LockIcon className="size-3.5" />
              {t.onlyCreatorChanges}
            </span>
          )
        )}
      </div>
      {expiresAt === null ? (
        <KeptWhileUsed days={keptDays ?? limits?.keptWhileUsedDays ?? null} />
      ) : (
        <TimeLeft expiresAt={expiresAt} />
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

/** `ExpiryWatch` confirms the expiry: a countdown only shows it. */
const ignoreExpiry = () => {};

/** The time left, large, and the hour the clip is deleted at, in the phase's color. */
function TimeLeft({ expiresAt }: { expiresAt: string }) {
  const t = useMessages().clip.expiry;
  const { locale } = useLocale();
  const phase = useExpiryPhase(expiresAt);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[2.125rem]/tight font-semibold tracking-tight">
        <Countdown expiresAt={expiresAt} onExpire={ignoreExpiry} />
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
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <RenewIcon className="size-5" />
        </span>
        <span className="text-lg/tight font-semibold">{m.clipCommon.keptWhileUsed}</span>
      </div>
      {days !== null && (
        <p className="flex items-center gap-2 rounded-lg bg-background px-3 py-2 text-xs text-muted-foreground">
          <ClockIcon className="size-3.5" />
          {m.clip.expiry.keptWhileUsedHint(days)}
        </p>
      )}
    </>
  );
}

/**
 * The expiry in few words, for the phone's settings button: the time left in its largest unit and
 * its phase's color, or that the clip is kept, as an icon. Each named for screen readers.
 */
export function ExpiryShort({ expiresAt }: { expiresAt: string | null }) {
  const m = useMessages();
  const phase = useExpiryPhase(expiresAt);
  if (expiresAt === null) {
    return (
      <span role="img" aria-label={m.clipCommon.keptWhileUsed} className="flex">
        <RenewIcon />
      </span>
    );
  }
  return (
    <span className={remainingTime({ phase })}>
      <span className="sr-only">{m.clip.panel.expiry} </span>
      <Countdown expiresAt={expiresAt} onExpire={ignoreExpiry} short />
    </span>
  );
}
