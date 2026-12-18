"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useMessages, type Messages } from "#/shared/i18n";
import { useAnnouncement } from "#/shared/ui";
import { outcomeOf } from "./transfer-history-list";
import { TransferPicker } from "./transfer-picker";
import { TransferPrompt } from "./transfer-prompt";
import { promptOf, promptShown } from "./transfer-shown";
import type { DirectTransfers } from "./use-direct-transfers";
import type { ClipSessionHandle } from "../../model/session/use-clip-session";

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
