"use client";

import { type ReactNode, useRef } from "react";
import { LINK_KINDS, SENDING_LINK_KINDS, tabMay, type LinkKind } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import {
  EyeIcon,
  FlameIcon,
  InboxIcon,
  LockIcon,
  MonitorIcon,
  SummaryInfoRow,
  SummaryRow,
  SummaryRows,
  SummarySwitchRow,
  useFocusFallback,
} from "#/shared/ui";
import { ClipPanel, type useClipPanel } from "./panel/clip-panel";
import { DeleteClip } from "./panel/delete-clip";
import { AloneOnClip, DeviceList, DeviceStack, useDevicesCount } from "./panel/device-list";
import { EncryptionControl } from "./panel/encryption-control";
import { ExpiryCard } from "./panel/expiry-card";
import { HolderLinkControl } from "./panel/holder-link-control";
import { KeySlotsControl } from "./panel/key-slots-control";
import { PANEL_ROW } from "./panel/panel-rows";
import { RememberKeyToggle } from "./panel/remember-key-toggle";
import { RemoveEncryption } from "./panel/remove-encryption";
import type { DirectTransfers } from "./transfer/use-direct-transfers";
import { keepsPassphraseSlot, slotOfKind } from "../model/session/key-slot-actions";
import type { ClipSessionHandle } from "../model/session/use-clip-session";
import { useHolderLink } from "../model/session/use-holder-link";
import { useWaitingEntries } from "../model/text/use-pending-entries";

/** Each kind of link's row in the panel, and its icon. */
/**
 * Whether the entries sent into `clip` open only with a link of `kind`'s secret: those of an
 * encrypted clip, sealed with their write-only link's (`EntryKeys.openerOf`). An unencrypted
 * clip's are taken as written, whatever became of their link.
 */
const entriesOpenedByLinks = (kind: LinkKind, clip: { keyId: string | null }) =>
  SENDING_LINK_KINDS.includes(kind) && clip.keyId !== null;

const LINK_ROWS = {
  read: { row: PANEL_ROW.readLink, icon: <EyeIcon /> },
  write: { row: PANEL_ROW.writeLink, icon: <InboxIcon /> },
} satisfies Record<LinkKind, { row: string; icon: ReactNode }>;

type SettingsProps = {
  handle: ClipSessionHandle;
  /** What this tab may change of the clip, or of the clip it is about to make. */
  may: { changeEncryption: boolean; changeBurn: boolean };
  /** Burn after read is on, or chosen for the clip about to be made. */
  burnOn: boolean;
  /** Files keep the key from changing: they were sealed under it. */
  keyChangeBlocked: boolean;
  /** The clip's link and title to open it elsewhere by; null where the page offers no sharing. */
  sharing: { url: string; title: string } | null;
  /** The page's direct transfers (`useDirectTransfers`). */
  direct: DirectTransfers;
};

/**
 * The clip's settings beside the text (a sheet on narrower screens): once the clip exists, its
 * expiry's card on top; then one line each that opens its controls: encryption (removing it last
 * in its row), burn after read and, once the clip exists, its read-only and write-only links; the
 * devices on it and
 * whether this one keeps its key. Delete, once the clip exists, at the foot.
 */
export function ClipSettingsPanel({
  panel,
  ...settings
}: SettingsProps & { panel: ReturnType<typeof useClipPanel> }) {
  return (
    <ClipPanel state={panel}>
      {/* Inside the panel, so a sheet the user closed opens afresh with every row closed. */}
      <SettingsRows {...settings} panel={panel} />
    </ClipPanel>
  );
}

function SettingsRows({
  handle,
  may,
  burnOn,
  keyChangeBlocked,
  sharing,
  panel,
  direct,
}: SettingsProps & { panel: ReturnType<typeof useClipPanel> }) {
  const m = useMessages();
  const t = m.clip;
  const { session, view, channel } = handle;
  const { clip, held, keyRemembered } = view;
  const { enableEncryption, enableSecretLink, disableEncryption } = session.actions;
  const { setBurn, extend, setLifetime, destroy, keySlots } = session.actions;
  const devicesCount = useDevicesCount(channel.devices);
  const blockedReason = keyChangeBlocked ? t.editor.removeFilesToEncrypt : null;

  const opensWith = held && [
    ...(slotOfKind(held, "passphrase") ? [t.encryption.passphrase] : []),
    ...(slotOfKind(held, "link") ? [t.encryption.secretLink] : []),
  ];
  const encryptionSummary = opensWith ? opensWith.join(" · ") : t.encryption.off;
  // Its creator turns encryption on or off; once an encrypted clip exists, also how it opens.
  const encryptionChanges = may.changeEncryption;
  const devicesSummary = [
    devicesCount,
    held && (keyRemembered ? t.remember.on : t.remember.off),
  ].filter(Boolean);
  const showsDevices = devicesSummary.length > 0;
  // A clip that burns after reading holds no link; an encrypted one's is made and opened under
  // the key the tab holds, as the panel shows only once it does.
  const linkable = clip !== null && !clip.burnAfterRead ? clip : null;
  const waiting = useWaitingEntries(session);
  const linksOf = {
    read: useHolderLink("read", linkable, held, panel.openRow === LINK_ROWS.read.row),
    write: useHolderLink("write", linkable, held, panel.openRow === LINK_ROWS.write.row),
  } satisfies Record<LinkKind, unknown>;
  // Every change of its key gives each of its links a new one (`saveUnderKey`).
  const holdsLinks =
    clip !== null && LINK_KINDS.some((kind) => linksOf[kind].holds(clip.links, clip.version));
  /** How many links of `kind` the clip holds: its row's, once it opened; else the clip's own. */
  const linkSummary = (kind: LinkKind) => {
    const { state } = linksOf[kind];
    const count =
      state.phase === "shown"
        ? state.links.length
        : (clip?.links.filter((link) => link.kind === kind).length ?? 0);
    return count === 0 ? m.links.panel.off : m.links.panel.on(count);
  };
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
          onExpire={() => void session.expiry.confirm()}
        />
      )}
      <SummaryRows
        open={panel.openRow}
        onOpenChange={panel.setOpenRow}
        className="overflow-hidden rounded-2xl border border-border bg-card"
      >
        {encryptionChanges ? (
          <SummaryRow
            value={PANEL_ROW.encryption}
            icon={<LockIcon />}
            title={t.panel.encryption}
            summary={encryptionSummary}
          >
            {held ? (
              clip && (
                <KeySlotsControl
                  hasPassphrase={slotOfKind(held, "passphrase") !== null}
                  hasLink={slotOfKind(held, "link") !== null}
                  keepsPassphrase={keepsPassphraseSlot(held)}
                  onSetPassphrase={keySlots.setPassphrase}
                  onChangePassphrase={keySlots.changePassphrase}
                  onRemovePassphrase={keySlots.removePassphrase}
                  onAddLink={keySlots.addSecretLink}
                  onRevokeLink={keySlots.revokeSecretLink}
                />
              )
            ) : (
              <EncryptionControl
                disabledReason={blockedReason}
                onEnable={enableEncryption}
                onEnableSecretLink={enableSecretLink}
              />
            )}
            {holdsLinks && (
              <p className="text-xs text-muted-foreground">{t.encryption.linksRenewed}</p>
            )}
            {held && (
              <div className="border-t border-border pt-2">
                <RemoveEncryption
                  disabledReason={blockedReason}
                  renewsLinks={holdsLinks}
                  onDisable={disableEncryption}
                />
              </div>
            )}
          </SummaryRow>
        ) : (
          (held || may.changeEncryption) && (
            <SummaryInfoRow
              icon={<LockIcon />}
              title={t.panel.encryption}
              summary={encryptionSummary}
            />
          )
        )}
        {may.changeBurn && (
          <SummarySwitchRow
            checked={burnOn}
            onCheckedChange={(on) => void setBurn(on)}
            icon={<FlameIcon />}
            title={m.clipCommon.burn.label}
            summary={burnOn ? m.clipCommon.burn.hint : t.encryption.off}
            description={m.clipCommon.burn.hint}
          />
        )}
        {linkable &&
          LINK_KINDS.map((kind) => {
            const link = linksOf[kind];
            return (
              <SummaryRow
                key={kind}
                value={LINK_ROWS[kind].row}
                icon={LINK_ROWS[kind].icon}
                title={m.links.panel.of[kind].title}
                summary={linkSummary(kind)}
              >
                <HolderLinkControl
                  kind={kind}
                  state={link.state}
                  error={link.error}
                  room={link.room}
                  maxLinks={link.maxLinks}
                  waitingLost={entriesOpenedByLinks(kind, linkable) ? waiting : 0}
                  canManage={tabMay("manageLinks", linkable, held)}
                  onGive={link.give}
                  onGiveAnew={link.giveAnew}
                  onTurnOff={link.turnOff}
                />
              </SummaryRow>
            );
          })}
        {showsDevices && (
          <SummaryRow
            value={PANEL_ROW.devices}
            icon={<MonitorIcon />}
            title={t.panel.devices}
            summary={
              <span className="flex items-center gap-2">
                {channel.devices.length > 1 && <DeviceStack devices={channel.devices} />}
                {devicesSummary.join(" · ")}
              </span>
            }
          >
            {channel.devices.length > 0 && (
              <DeviceList
                devices={channel.devices}
                selfKey={channel.presenceKey}
                selfIsOwner={clip?.isOwner ?? false}
                onSend={direct.offered ? direct.send : undefined}
                sendNote={
                  direct.noWebRtc
                    ? t.transfer.noWebRtc
                    : direct.offered && direct.sameNetworkOnly && channel.devices.length > 1
                      ? t.transfer.noStunHint
                      : null
                }
              />
            )}
            {channel.devices.length === 1 && sharing && <AloneOnClip url={sharing.url} />}
            {/* The key of the slot it was opened through: a passphrase's or a link's. */}
            {held && (
              <div className="border-t border-border pt-3">
                <RememberKeyToggle
                  on={keyRemembered}
                  onChange={(on) => void session.keys.setRemembered(on)}
                />
              </div>
            )}
          </SummaryRow>
        )}
      </SummaryRows>
      {clip && (
        <DeleteClip onDelete={destroy} openRow={panel.openRow} onOpenRowChange={panel.setOpenRow} />
      )}
    </div>
  );
}
