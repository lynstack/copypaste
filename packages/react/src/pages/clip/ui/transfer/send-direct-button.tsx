"use client";

import { useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, TransferIcon } from "#/shared/ui";
import type { DirectTransfers } from "./use-direct-transfers";

/**
 * The editor toolbar's Send directly: opens the browser's file picker, then asks which device to
 * send the files picked to (`DirectTransfers.pick`). Its label shows from `sm`; on phones the
 * icon stands alone, the label still read.
 */
export function SendDirectButton({ direct }: { direct: Pick<DirectTransfers, "pick"> }) {
  const onPick = (files: File[]) => direct.pick(files, false);
  const t = useMessages().clip.transfer;
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="ghost" size="xs" onClick={() => inputRef.current?.click()}>
        <TransferIcon />
        <span className="max-sm:sr-only">{t.sendDirectly}</span>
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
