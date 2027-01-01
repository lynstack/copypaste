"use client";

import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useMessages } from "#/shared/i18n";
import { FileButton } from "#/shared/ui";
import type { DirectTransfers } from "./use-direct-transfers";

/**
 * The direct transfers' heading's Send directly: opens the browser's file picker, then asks which
 * device to send the files picked to (`DirectTransfers.pick`). Disabled while sending one isn't
 * offered, the column's note saying why.
 */
export function SendDirectButton({
  direct,
}: {
  direct: Pick<DirectTransfers, "pick" | "offered">;
}) {
  const t = useMessages().clip.transfer;
  return (
    <FileButton multiple disabled={!direct.offered} onPick={(files) => direct.pick(files, false)}>
      <TransferIcon className="size-3.5" />
      {t.sendDirectly}
    </FileButton>
  );
}
