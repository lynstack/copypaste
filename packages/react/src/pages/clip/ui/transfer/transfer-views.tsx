"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useMessages, type Messages } from "#/shared/i18n";
import { useAnnouncement } from "#/shared/ui";
import { outcomeOf, TransferHistoryList } from "./transfer-history-list";
import { TransferPicker } from "./transfer-picker";
import { TransferPrompt } from "./transfer-prompt";
import { TransferRow } from "./transfer-row";
import { promptOf, promptShown, showsRow } from "./transfer-shown";
import type { DirectTransfers } from "./use-direct-transfers";
import type { ClipSessionHandle } from "../../model/session/use-clip-session";

/**
 * What the files card shows of the direct transfers: the rows of those that show among the
 * clip's files (`showsRow`), then the history; null while there are neither.
 */
export function useDirectFiles(direct: DirectTransfers) {
  const t = useMessages().clip.transfer;
  const rows = direct.entries.filter(showsRow);
  const shownIds = new Set(rows.map((e) => e.id));
  // A transfer still shown as a row isn't repeated in the history below it.
  const past = direct.history.filter((item) => !shownIds.has(item.id));
  const count = rows.length + past.length;
  if (count === 0) return undefined;
  const content = (
    <>
      {rows.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2" aria-label={t.listTitle}>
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
      <TransferHistoryList items={past} onClear={direct.clearHistory} />
    </>
  );
  return { count, content };
}

/**
 * The card over the page: the prompt of the oldest transfer that asks something of the person
 * (`promptShown`), or else the device to send the files picked to (`TransferPicker`). Closes the
 * panel's sheet as each prompt opens: a modal sheet over the page would leave it out of reach.
 * Says each new prompt, and each transfer that ends while the page shows, to a screen reader
 * wherever focus is: the history a page loads as it opens is no news.
 */
export function TransferCard({
  direct,
  channel,
  url,
  panel,
}: {
  direct: DirectTransfers;
  /** The clip's channel: the devices on it but this one go in the picker. */
  channel: Pick<ClipSessionHandle["channel"], "devices" | "presenceKey">;
  /** The clip's link. */
  url: string;
  /** The clip's panel, whose sheet closes as a prompt opens. */
  panel: { dialog: { setOpen: (open: boolean) => void } };
}) {
  const devices = channel.devices.filter((d) => d.key !== channel.presenceKey);
  const onShown = () => panel.dialog.setOpen(false);
  const t = useMessages().clip.transfer;
  const prompting = promptShown(direct.entries);
  const shown = prompting && `${prompting.id} ${promptOf(prompting)}`;
  const tellShown = useEffectEvent(onShown);
  useEffect(() => {
    if (shown) tellShown();
  }, [shown]);
  useAnnouncement(
    prompting && promptOf(prompting) === "invite" ? `${t.inviteTitle} ${prompting.file.name}` : "",
  );
  const [openedAt] = useState(() => Date.now());
  useAnnouncement(lastEnded(direct, t, openedAt), { politeness: "assertive" });
  if (prompting) {
    return (
      <TransferPrompt
        entry={prompting}
        peer={prompting.peerName ?? direct.nameOf(prompting.peer)}
        sameNetworkOnly={direct.sameNetworkOnly}
        onAct={(action) => direct.act(prompting.id, action)}
      />
    );
  }
  if (!direct.picking) return null;
  return (
    <TransferPicker picking={direct.picking} devices={devices} url={url} onPicked={direct.picked} />
  );
}

/**
 * What the newest transfer that ended at `since` (epoch ms) or after says: done or not, at this
 * end, of its file; "" while none did.
 */
function lastEnded(direct: DirectTransfers, t: Messages["clip"]["transfer"], since: number) {
  const last = direct.history.at(-1);
  return last && last.at >= since ? `${last.name}: ${outcomeOf(t, last).said}` : "";
}
