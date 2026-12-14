"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { LINK_KINDS, type LinkKind } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import {
  Button,
  buttonVariants,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyButton,
  EyeIcon,
  InboxIcon,
  LinkIcon,
  QrCodeIcon,
  ShareIcon,
} from "#/shared/ui";
import { SettingPopover } from "./header-settings";
import type { useClipPanel } from "./panel/clip-panel";
import { PANEL_ROW } from "./panel/panel-rows";
import { LinkSettings } from "./panel/settings-controls";
import { ClipQrCode } from "./panel/share-menu";
import { LINK_ROWS, type ClipSettings } from "./panel/use-clip-settings";

type Panel = ReturnType<typeof useClipPanel>;

const LINK_ICONS = {
  read: <EyeIcon />,
  write: <InboxIcon />,
} satisfies Record<LinkKind, ReactNode>;

const noSubscribe = () => () => {};
const canShare = () => typeof navigator.share === "function";

/** A line of the share menu: its icon, its name, what it holds now, and where it leads. */
function MenuLine({
  icon,
  title,
  value,
  leads = false,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  value?: string;
  /** It opens a page of the menu, which a chevron says. */
  leads?: boolean;
  onClick: () => void;
}) {
  return (
    <Button variant="ghost" onClick={onClick}>
      <span className="flex w-full items-center gap-3 text-foreground">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          {icon}
        </span>
        <span className="flex-1 text-left">{title}</span>
        {value && <span className="text-xs text-muted-foreground">{value}</span>}
        {leads && (
          <span className="text-muted-foreground">
            <ChevronRightIcon />
          </span>
        )}
      </span>
    </Button>
  );
}

/** A page of the menu, under a line that goes back to the menu. */
function MenuPage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const t = useMessages().clip.header;
  return (
    <div className="flex flex-col gap-3 p-1.5">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-xs" aria-label={t.back} onClick={onBack}>
          <span className="flex rotate-180">
            <ChevronRightIcon />
          </span>
        </Button>
        <p className="text-sm font-semibold">{title}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * Copy link, the header's main action, joined to a button whose menu holds the other ways to
 * share: the link's QR code, the system's share sheet where there is one, and the clip's read-only
 * and write-only links once it can hold them (`settings.linkable`), each on a page of the menu.
 * A dot on the button says some link of the clip's is on.
 */
export function ShareSplitButton({
  settings,
  panel,
  url,
  title,
}: {
  settings: ClipSettings;
  panel: Panel;
  url: string;
  title: string;
}) {
  const m = useMessages();
  const t = m.clip;
  const sharable = useSyncExternalStore(noSubscribe, canShare, () => false);
  const { linkable, linkCount } = settings;
  const linksOn = linkable !== null && LINK_KINDS.some((kind) => linkCount(kind) > 0);
  const page = panel.openRow;
  /** The kind of link whose page of the menu shows, if one does. */
  const linkPage = LINK_KINDS.find((kind) => LINK_ROWS[kind] === page);
  const back = () => panel.setOpenRow(PANEL_ROW.share);
  return (
    <div className="flex shrink-0">
      <CopyButton
        label={t.editor.copyLink}
        value={url}
        icon={<LinkIcon />}
        variant="default"
        shape="joinedStart"
      />
      <SettingPopover
        panel={panel}
        rows={[PANEL_ROW.share, PANEL_ROW.qr, LINK_ROWS.read, LINK_ROWS.write]}
        label={t.share.title}
        triggerLabel={linksOn ? t.header.moreSharingLinksOn : t.header.moreSharing}
        triggerClassName={buttonVariants({
          variant: "default",
          size: "icon",
          shape: "joinedEnd",
          className: "relative border-l border-primary-foreground/30",
        })}
        trigger={
          <>
            <ChevronDownIcon />
            {linksOn && (
              <span
                aria-hidden
                className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary-foreground"
              />
            )}
          </>
        }
        className="w-80 p-1.5"
      >
        {page === PANEL_ROW.qr ? (
          <MenuPage title={t.qr.title} onBack={back}>
            <div className="flex justify-center">
              <ClipQrCode url={url} />
            </div>
          </MenuPage>
        ) : linkable && linkPage ? (
          <MenuPage title={m.links.panel.of[linkPage].title} onBack={back}>
            <LinkSettings settings={settings} kind={linkPage} linkable={linkable} />
          </MenuPage>
        ) : (
          <div className="flex flex-col">
            <MenuLine
              icon={<QrCodeIcon />}
              title={t.qr.title}
              leads
              onClick={() => panel.setOpenRow(PANEL_ROW.qr)}
            />
            {sharable && (
              <MenuLine
                icon={<ShareIcon />}
                title={t.share.toApp}
                onClick={() => {
                  navigator.share({ url, title }).catch(() => {
                    // Dismissing the share sheet rejects; nothing to report.
                  });
                }}
              />
            )}
            {linkable ? (
              <>
                <span className="mx-1.5 my-1 h-px bg-border" />
                <p className="px-2.5 pt-1 pb-0.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t.header.limitedLinks}
                </p>
                {LINK_KINDS.map((kind) => (
                  <MenuLine
                    key={kind}
                    icon={LINK_ICONS[kind]}
                    title={m.links.panel.of[kind].title}
                    value={settings.linkSummary(kind)}
                    leads
                    onClick={() => panel.setOpenRow(LINK_ROWS[kind])}
                  />
                ))}
              </>
            ) : (
              settings.view.clip?.burnAfterRead && (
                <p className="border-t border-border px-2.5 pt-2.5 pb-1.5 text-xs text-muted-foreground">
                  {t.header.burnHasNoLinks}
                </p>
              )
            )}
          </div>
        )}
      </SettingPopover>
    </div>
  );
}
