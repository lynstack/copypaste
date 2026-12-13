"use client";

import { useMessages } from "#/shared/i18n";
import {
  buttonVariants,
  CopyButton,
  LinkIcon,
  Popover,
  QrCodeIcon,
  ShareButton,
} from "#/shared/ui";
import { ClipQrCode } from "./share-menu";

/**
 * Sharing the clip from the header, from `lg` (below it, the bottom bar has its buttons): Copy
 * link, the link's QR code behind a button, and the system's share sheet where there is one.
 */
export function ShareButtons({ url, title }: { url: string; title: string }) {
  const t = useMessages().clip;
  return (
    <div className="flex shrink-0 items-center gap-2">
      <CopyButton label={t.editor.copyLink} value={url} icon={<LinkIcon />} variant="default" />
      <Popover
        label={t.qr.title}
        triggerLabel={t.qr.title}
        trigger={<QrCodeIcon />}
        triggerClassName={buttonVariants({ variant: "secondary", size: "icon" })}
        align="end"
        className="flex w-64 flex-col items-center gap-3 p-4"
      >
        <p className="text-sm font-medium">{t.qr.title}</p>
        <ClipQrCode url={url} />
      </Popover>
      <ShareButton url={url} title={title} label={t.share.toApp} iconOnly />
    </div>
  );
}
