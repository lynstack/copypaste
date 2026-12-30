"use client";

import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { XIcon } from "@lynstack/gom-react/icons/x";
import { formatSize, useLocale, useMessages, type Messages } from "#/shared/i18n";
import { fileKind } from "#/shared/lib";
import type { HistoryItem } from "../../model/transfer/transfer-history";
import { FileTile } from "../files/file-tile";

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
 * The clip's transfers that ended, in the order given: each file, the device it went to or came
 * from, its size, when, and whether it went. Nothing while there are none.
 */
export function TransferHistoryList({ items }: { items: readonly HistoryItem[] }) {
  const m = useMessages();
  const t = m.clip.transfer;
  const { locale } = useLocale();
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col divide-y divide-border">
      {items.map((item) => {
        const { said, done } = outcomeOf(t, item);
        const peer = item.peer || m.clip.devices.unknown;
        const who = item.role === "sending" ? t.historyTo(peer) : t.historyFrom(peer);
        return (
          <li key={item.id} className="flex items-center gap-3 py-2 text-sm">
            <FileTile
              file={fileKind(item.name, "")}
              badge={
                done ? { tone: "done", icon: <CheckIcon /> } : { tone: "ended", icon: <XIcon /> }
              }
            />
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
  );
}
