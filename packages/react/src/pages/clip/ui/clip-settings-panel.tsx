"use client";

import { EyeIcon } from "@lynstack/gom-react/icons/eye";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { InboxIcon } from "@lynstack/gom-react/icons/inbox";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { MonitorIcon } from "@lynstack/gom-react/icons/monitor";
import { useRef, type ReactNode } from "react";
import { LINK_KINDS, tabMay, type LinkKind } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { SummaryRow, SummaryRows, SummarySwitchRow, useFocusFallback } from "#/shared/ui";
import { ClipPanel, type useClipPanel } from "./panel/clip-panel";
import { panelPart } from "./panel/cross-lg";
import { DeleteClip } from "./panel/delete-clip";
import { DeviceStack } from "./panel/device-list";
import { ExpiryCard } from "./panel/expiry-card";
import { PanelDraftsContext } from "./panel/panel-drafts";
import { PANEL_ROW } from "./panel/panel-rows";
import { DevicesSettings, EncryptionSettings, LinkSettings } from "./panel/settings-controls";
import { LINK_ROWS, useClipSettings, type ClipSettingsProps } from "./panel/use-clip-settings";
import type { DirectTransfers } from "./transfer/use-direct-transfers";

/** Each kind of link's icon. */
const LINK_ICONS = {
  read: <EyeIcon />,
  write: <InboxIcon />,
} satisfies Record<LinkKind, ReactNode>;

type SheetProps = ClipSettingsProps & {
  panel: ReturnType<typeof useClipPanel>;
  /** The page's direct transfers (`useDirectTransfers`). */
  direct: DirectTransfers;
};

/**
 * The clip's settings in a sheet, below `lg` (from `lg` the header's buttons hold them): the
 * clip's expiry's card on top once it exists, then one line each that opens its controls, in the
 * header's order: encryption (with whether this device keeps the key), burn after read and, once
 * the clip exists, its read-only and write-only links; the devices on it. Delete, once the clip
 * exists, at the foot.
 */
export function ClipSettingsPanel({ panel, ...props }: SheetProps) {
  return (
    <ClipPanel state={panel}>
      {/* Inside the panel, so a sheet the user closed opens afresh with every row closed. */}
      <PanelDraftsContext value={panel.drafts}>
        <SettingsRows {...props} panel={panel} />
      </PanelDraftsContext>
    </ClipPanel>
  );
}

function SettingsRows({ panel, direct, ...props }: SheetProps) {
  const m = useMessages();
  const t = m.clip;
  const settings = useClipSettings(props, panel.openRow);
  const { session, view, channel, encryptionSummary, devicesCount, linkable } = settings;
  const { clip, held } = view;
  const { may, burnOn, sharing } = props;
  const { setBurn, extend, setLifetime, destroy } = session.actions;
  const rowsRef = useRef<HTMLDivElement>(null);
  // A control that leaves with its whole row or the foot (encryption turned on or off) hands
  // focus to the panel's first control, never to the body.
  const keepsFocus = useFocusFallback(
    () => rowsRef.current?.querySelector<HTMLElement>("button, input") ?? null,
  );

  return (
    <div ref={rowsRef} className="flex flex-col gap-3" {...keepsFocus}>
      {clip && (
        <ExpiryCard
          expiresAt={clip.expiresAt}
          keptDays={clip.keptDays}
          canChangeLifetime={tabMay("changeLifetime", clip, held)}
          onExtend={extend}
          onLifetime={setLifetime}
        />
      )}
      <SummaryRows
        open={panel.openRow}
        onOpenChange={panel.setOpenRow}
        className="overflow-hidden rounded-2xl border border-border bg-card"
      >
        {(may.changeEncryption || held) && (
          <SummaryRow
            value={PANEL_ROW.encryption}
            icon={<LockIcon />}
            title={t.panel.encryption}
            summary={encryptionSummary}
          >
            <EncryptionSettings settings={settings} changes={may.changeEncryption} />
          </SummaryRow>
        )}
        {may.changeBurn && (
          <SummarySwitchRow
            {...panelPart(PANEL_ROW.burn)}
            checked={burnOn}
            onCheckedChange={(on) => void setBurn(on)}
            icon={<FlameIcon />}
            title={m.clipCommon.burn.label}
            summary={burnOn ? t.panel.on : t.encryption.off}
            description={m.clipCommon.burn.hint}
          />
        )}
        {linkable &&
          LINK_KINDS.map((kind) => (
            <SummaryRow
              key={kind}
              value={LINK_ROWS[kind]}
              icon={LINK_ICONS[kind]}
              title={m.links.panel.of[kind].title}
              summary={settings.linkSummary(kind)}
            >
              <LinkSettings settings={settings} kind={kind} linkable={linkable} />
            </SummaryRow>
          ))}
        {devicesCount && (
          <SummaryRow
            value={PANEL_ROW.devices}
            icon={<MonitorIcon />}
            title={t.panel.devices}
            summary={
              <span className="flex items-center justify-end gap-2">
                {channel.devices.length > 1 && <DeviceStack devices={channel.devices} />}
                {devicesCount}
              </span>
            }
          >
            <DevicesSettings settings={settings} sharing={sharing} direct={direct} />
          </SummaryRow>
        )}
      </SummaryRows>
      {clip && (
        <DeleteClip onDelete={destroy} openRow={panel.openRow} onOpenRowChange={panel.setOpenRow} />
      )}
    </div>
  );
}
