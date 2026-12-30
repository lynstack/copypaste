"use client";

import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button } from "#/shared/ui";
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
  const onPick = (files: File[]) => direct.pick(files, false);
  const t = useMessages().clip.transfer;
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        variant="secondary"
        size="xs"
        disabled={!direct.offered}
        onClick={() => inputRef.current?.click()}
      >
        <TransferIcon className="size-3.5" />
        {t.sendDirectly}
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) onPick(files);
        }}
      />
    </>
  );
}
