"use client";

import { FileIcon } from "@lynstack/gom-react/icons/file";
import { TransferIcon } from "@lynstack/gom-react/icons/transfer";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useSiteLimits } from "#/shared/api";
import { formatSize, useLocale, useMessages } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { Button } from "#/shared/ui";
import { FLOATING_CARD } from "./transfer-prompt";
import { useCardFocus } from "./use-card-focus";
import type { Picking } from "./use-direct-transfers";
import { ClipQrCode } from "../panel/share-menu";

/**
 * Asks which device on the clip to send `picking`'s files to, the first one chosen already; with
 * no other device on the clip, how to open it on one, which then shows here. Focus moves to its
 * title as it opens, and goes back where it was once it closes.
 */
export function TransferPicker({
  picking,
  devices,
  url,
  onPicked,
}: {
  picking: Picking;
  /** The other devices on the clip, as the Devices list shows them. */
  devices: readonly ChannelDevice[];
  /** The clip's link, for its QR code. */
  url: string;
  /** The device chosen, or none (null) when the person cancels. */
  onPicked: (key: string | null) => void;
}) {
  const m = useMessages();
  const t = m.clip.transfer;
  const { locale } = useLocale();
  const limits = useSiteLimits();
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = devices.some((d) => d.key === chosen) ? chosen : (devices[0]?.key ?? null);
  const cancel = useEffectEvent(() => onPicked(null));
  useCardFocus(titleRef);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const [first, ...more] = picking.files;
  if (!first) return null;
  const size = formatSize(first.size, locale);
  const maxFile = limits ? formatSize(limits.maxFileBytes, locale) : "";
  return (
    <div role="dialog" aria-labelledby={titleId} className={FLOATING_CARD}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary [&_svg]:size-4">
          <FileIcon />
        </span>
        <div className="min-w-0">
          <h2
            id={titleId}
            ref={titleRef}
            tabIndex={-1}
            className="truncate font-semibold outline-none"
          >
            {picking.tooLarge ? t.tooLargeTitle(first.name) : first.name}
          </h2>
          <p className="text-muted-foreground">
            {picking.tooLarge ? t.tooLargeBody(size, maxFile) : t.notUploaded(size)}
            {more.length > 0 && ` · ${t.moreFiles(more.length)}`}
          </p>
        </div>
      </div>
      {devices.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t.pickTitle}
          </legend>
          {devices.map((d) => (
            <label
              key={d.key}
              className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 has-checked:border-primary has-checked:bg-primary/10"
            >
              <input
                type="radio"
                name={titleId}
                checked={shown === d.key}
                onChange={() => setChosen(d.key)}
                className="accent-primary"
              />
              <span className="min-w-0 truncate font-medium">
                {d.device || m.clip.devices.unknown}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-dashed border-border p-3">
          <ClipQrCode url={url} compact />
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t.aloneTitle}</p>
            <p className="text-xs text-muted-foreground">{t.aloneBody}</p>
          </div>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onPicked(null)}>
          {t.cancel}
        </Button>
        <Button disabled={shown === null} onClick={() => onPicked(shown)}>
          <TransferIcon />
          {picking.tooLarge ? t.sendDirectly : t.sendInvite}
        </Button>
      </div>
    </div>
  );
}
