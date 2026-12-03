"use client";

import { useId } from "react";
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
 * The clip's link above its settings, from `lg` (below it, the bottom bar has its buttons): its
 * name, the link itself, Copy link, the link's QR code behind a button, and the system's share
 * sheet where there is one.
 */
export function ShareCard({ url, title }: { url: string; title: string }) {
  const m = useMessages();
  const t = m.clip;
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3.5"
    >
      <h3 id={headingId} className="text-sm text-muted-foreground">
        {m.common.share}
      </h3>
      <p className="truncate rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
        {url}
      </p>
      <div className="flex gap-2">
        <CopyButton
          label={t.editor.copyLink}
          value={url}
          icon={<LinkIcon />}
          variant="default"
          className="flex-1"
        />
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
    </section>
  );
}
