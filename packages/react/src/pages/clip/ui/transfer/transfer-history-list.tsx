"use client";

import { formatSize, useLocale, useMessages, type Messages } from "#/shared/i18n";
import { Button } from "#/shared/ui";
import type { HistoryItem } from "../../model/transfer/transfer-history";

type Words = Messages["clip"]["transfer"];

/** How a transfer that ended reads in the history: done, or not, at this end. */
export function outcomeOf(t: Words, item: HistoryItem): { said: string; done: boolean } {
  const done = item.outcome === "done";
  if (item.role === "sending") return { said: done ? t.outcomeSent : t.outcomeNotSent, done };
  return { said: done ? t.outcomeSaved : t.outcomeNotSaved, done };
}

/** The time of day `at` (epoch ms) was, in the page's language. */
const timeOf = (at: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(at);

/**
 * The clip's transfers that ended, newest first: each file, the device it went to or came from,
 * its size, when, and whether it went; with what the history keeps, and a way to clear it.
 */
export function TransferHistoryList({
  items,
  onClear,
}: {
  items: readonly HistoryItem[];
  onClear: () => void;
}) {
  const m = useMessages();
  const t = m.clip.transfer;
  const { locale } = useLocale();
  if (items.length === 0) return null;
  return (
    <div className="mt-3 flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t.finished}
        </h3>
        <Button variant="ghost" size="xs" onClick={onClear}>
          {t.clearHistory}
        </Button>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {items.toReversed().map((item) => {
          const { said, done } = outcomeOf(t, item);
          const peer = item.peer || m.clip.devices.unknown;
          const who = item.role === "sending" ? t.historyTo(peer) : t.historyFrom(peer);
          return (
            <li key={item.id} className="flex items-center gap-3 py-2 text-sm">
              <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground"
              >
                {item.role === "sending" ? "↑" : "↓"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {who} · {formatSize(item.size, locale)} · {timeOf(item.at, locale)}
                </span>
              </span>
              <span
                className={`shrink-0 text-xs font-semibold ${done ? "text-success-foreground" : "text-destructive"}`}
              >
                {said}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{t.historyNote}</p>
    </div>
  );
}
