"use client";

import { cva } from "@lynstack/class-recipe";
import { InfoIcon } from "@lynstack/gom-react/icons/info";
import { RefreshIcon } from "@lynstack/gom-react/icons/refresh";
import { useEffect, useState } from "react";
import { useLocale, useMessages } from "#/shared/i18n";
import { Button, iconButtonVariants, Popover, Spinner, useAnnouncement } from "#/shared/ui";
import type { CheckOutcome } from "../model/session/use-clip-session";

/** How long "Nothing new" stays after a check that found the clip as it was. */
export const NOTHING_NEW_MS = 3_000;

type CheckState = "idle" | "checking" | "nothingNew" | "failed";

/** What the footer says once a check is done, by what it found. */
const AFTER_CHECK: Record<CheckOutcome, CheckState> = {
  same: "nothingNew",
  changed: "idle",
  failed: "failed",
};

/** The footer's words: a failure in the destructive color. */
export const checkWords = cva({
  base: "truncate",
  variants: { failed: { true: "text-destructive", false: "" } },
});

/**
 * Where live sync brings no change, at the end of the text's footer: when the server last gave
 * this page the clip (`loadedAt`), with `why` it doesn't follow on its own behind an info button
 * where the page says so nowhere else, then a button that fetches the clip again, so two devices
 * open side by side need no reload. While `check` runs it spins and takes no second press. A check
 * that reached the server is read to screen readers, each one again, and says "Nothing new" for
 * `NOTHING_NEW_MS` when the server found the clip as the page held it; one that failed says so
 * until the next. Its words give way first when the line is short; the button never does.
 */
export function CheckForChanges({
  check,
  why,
  loadedAt,
}: {
  check: () => Promise<CheckOutcome>;
  /**
   * Why the page doesn't follow the clip on its own: the info button's name and what it opens;
   * null where the header says it.
   */
  why: { label: string; hint: string } | null;
  /** When the server last answered a load of the clip (ms); null before it has. */
  loadedAt: number | null;
}) {
  const t = useMessages().clip.status;
  const { locale } = useLocale();
  const [state, setState] = useState<CheckState>("idle");
  const [checks, setChecks] = useState(0);
  useAnnouncement(checks > 0 ? t.checkedForChanges : "", { key: checks });
  useEffect(() => {
    if (state !== "nothingNew") return;
    const timer = setTimeout(() => setState("idle"), NOTHING_NEW_MS);
    return () => clearTimeout(timer);
  }, [state, checks]);
  const run = async () => {
    setState("checking");
    const outcome = await check();
    if (outcome !== "failed") setChecks((n) => n + 1);
    setState(AFTER_CHECK[outcome]);
  };
  const time =
    loadedAt === null
      ? null
      : new Date(loadedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const said: Record<CheckState, string | null> = {
    idle: time && t.loadedAt(time),
    checking: time && t.loadedAt(time),
    nothingNew: t.nothingNew,
    failed: t.checkFailedShort,
  };
  return (
    <span className="flex min-w-0 items-center gap-1">
      {why && (
        <Popover
          align="end"
          side="top"
          label={why.label}
          trigger={<InfoIcon className="size-3.5" />}
          triggerLabel={why.label}
          triggerClassName={iconButtonVariants({
            size: "xs",
            className: "-my-px",
          })}
          className="w-72 p-3 text-sm"
        >
          {why.hint}
        </Popover>
      )}
      <span
        role={state === "failed" ? "alert" : undefined}
        className={checkWords({ failed: state === "failed" })}
      >
        {said[state]}
      </span>
      <Button
        variant="ghost"
        size="xs"
        className="-my-px shrink-0"
        busy={state === "checking"}
        onClick={() => void run()}
      >
        {state === "checking" ? <Spinner /> : <RefreshIcon className="size-3.5" />}
        <span className="max-sm:sr-only">
          {state === "checking" ? t.checkingForChanges : t.checkForChanges}
        </span>
      </Button>
    </span>
  );
}
