"use client";

import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useMessages, useSay } from "#/shared/i18n";
import { Button } from "#/shared/ui";
import { SendDirectButton } from "./send-direct-button";
import { TransferHistoryList } from "./transfer-history-list";
import { TransferRow } from "./transfer-row";
import { showsRow } from "./transfer-shown";
import type { DirectTransfers } from "./use-direct-transfers";
import { EmptyNote, FileColumn, useShownRows } from "../files/file-column";

/** The column's heading. */
const DIRECT_HEADING_ID = "direct-heading";

/**
 * Whether the files card has a column of direct transfers: where the page offers sending files
 * directly (`DirectTransfers.shown`), or still shows one that went or the history of those.
 */
export const showsDirectFiles = (direct: DirectTransfers) =>
  direct.shown || direct.entries.some(showsRow) || direct.history.length > 0;

/**
 * The files card's column of the files sent straight between this tab and another device: its
 * heading, with Send directly; the transfers that show among the files (`showsRow`), then the
 * history of those that ended, newest first; and a line saying what the history keeps, with a
 * way to clear it. While it holds none, a note says what sending directly does, that no other
 * device has the clip open (`alone`), or why it can't be done now.
 */
export function DirectFiles({ direct, alone }: { direct: DirectTransfers; alone: boolean }) {
  const t = useMessages().clip.transfer;
  const say = useSay();
  const rows = direct.entries.filter(showsRow);
  const shownIds = new Set(rows.map((e) => e.id));
  // A transfer still shown as a row isn't repeated in the history below it.
  const past = direct.history.filter((item) => !shownIds.has(item.id));
  const { shown, toggle } = useShownRows(past.length);
  const empty = rows.length === 0 && past.length === 0;
  const why = direct.blocked ? say(direct.blocked) : alone ? t.aloneHint : t.emptyHint;

  return (
    <FileColumn
      headingId={DIRECT_HEADING_ID}
      title={t.sendDirectly}
      action={direct.shown && <SendDirectButton direct={direct} />}
      hint={
        past.length > 0 && (
          <>
            <span className="flex-1">{t.historyNote}</span>
            <Button variant="ghost" size="xs" onClick={direct.clearHistory}>
              {t.clearHistory}
            </Button>
          </>
        )
      }
    >
      {empty && <EmptyNote icon={<TransferIcon />}>{why}</EmptyNote>}
      {rows.length > 0 && (
        <ul className="flex flex-col" aria-label={t.listTitle}>
          {rows.map((entry) => (
            <TransferRow
              key={entry.id}
              entry={entry}
              peer={entry.peerName ?? direct.nameOf(entry.peer)}
              onAct={(action) => direct.act(entry.id, action)}
            />
          ))}
        </ul>
      )}
      <TransferHistoryList items={past.toReversed().slice(0, shown)} />
      {toggle}
    </FileColumn>
  );
}
