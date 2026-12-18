"use client";

import { QrCode } from "@ark-ui/react/qr-code";
import { cva } from "@lynstack/class-recipe";
import { useMessages } from "#/shared/i18n";
import { buttonVariants, CopyButton, LinkIcon, Popover, ShareButton, ShareIcon } from "#/shared/ui";

/**
 * The Share button and its panel: Copy link and, where the system has one, its share sheet, then
 * the link's QR code and the link.
 */
export function ShareMenu({
  url,
  title,
  side,
  triggerClassName,
  large = false,
}: {
  url: string;
  /** The page title the share sheet passes on. */
  title: string;
  /** "top" for the bar at the bottom of a phone's screen. */
  side?: "bottom" | "top";
  /** Layout classes for the button, such as its width in a bar. */
  triggerClassName?: string;
  /**
   * As tall as the bottom bar's main button beside it, its icon alone (its words read to screen
   * readers), so Copy link keeps the room.
   */
  large?: boolean;
}) {
  const m = useMessages();
  const t = m.clip;
  return (
    <Popover
      side={side}
      portal
      align="end"
      label={t.share.title}
      className="flex w-72 flex-col items-center gap-3 p-4"
      triggerClassName={buttonVariants({
        variant: "secondary",
        size: large ? "lg" : "default",
        shape: large ? "large" : "default",
        className: triggerClassName,
      })}
      trigger={
        <>
          <ShareIcon />
          {large ? <span className="sr-only">{m.common.share}</span> : m.common.share}
        </>
      }
    >
      <div className="flex w-full flex-col gap-2">
        <CopyButton label={t.editor.copyLink} value={url} icon={<LinkIcon />} variant="default" />
        <ShareButton url={url} title={title} label={t.share.toApp} />
      </div>
      <p className="text-sm font-medium">{t.qr.title}</p>
      <ClipQrCode url={url} />
    </Popover>
  );
}

// Black on white in both themes, with its quiet zone: what scanners read.
export const qrCode = cva({
  base: "shrink-0 rounded-lg bg-white",
  variants: { compact: { true: "size-24 p-1.5", false: "size-52 p-2" } },
});

/**
 * The link's QR code, and under it the link unless `compact` (small, beside words of its own). It
 * lays out its own column, whatever its parent's direction.
 */
export function ClipQrCode({ url, compact = false }: { url: string; compact?: boolean }) {
  const t = useMessages().clip;
  const code = (
    <QrCode.Root
      value={url}
      encoding={{ ecc: "M" }}
      role="img"
      aria-label={t.qr.alt}
      className={qrCode({ compact })}
    >
      <QrCode.Frame className="size-full">
        <QrCode.Pattern />
      </QrCode.Frame>
    </QrCode.Root>
  );
  if (compact) return code;
  return (
    <div className="flex w-full flex-col items-center gap-2">
      {code}
      <p className="w-full text-center font-mono text-xs break-all text-muted-foreground">{url}</p>
    </div>
  );
}
