"use client";

import { tabMay, type LinkKind } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { panelPart } from "./cross-lg";
import { AloneOnClip, DeviceList } from "./device-list";
import { EncryptionControl } from "./encryption-control";
import { HolderLinkControl } from "./holder-link-control";
import { KeySlotsControl } from "./key-slots-control";
import { PANEL_ROW } from "./panel-rows";
import { RememberKeyToggle } from "./remember-key-toggle";
import { RemoveEncryption } from "./remove-encryption";
import {
  entriesOpenedByLinks,
  LINK_ROWS,
  type ClipSettings,
  type ClipSettingsProps,
} from "./use-clip-settings";
import { keepsPassphraseSlot, slotOfKind } from "../../model/session/key-slot-actions";
import type { DirectTransfers } from "../transfer/use-direct-transfers";

/**
 * The clip's encryption: for whoever may change it, turning it on, or how it opens and turning it
 * off (`changes`); for anyone else, how it opens. Then whether this device keeps the key, once the
 * tab holds one.
 */
export function EncryptionSettings({
  settings,
  changes,
}: {
  settings: ClipSettings;
  /** This tab may change the clip's encryption. */
  changes: boolean;
}) {
  const t = useMessages().clip;
  const { session, view, blockedReason, holdsLinks, encryptionSummary } = settings;
  const { clip, held, keyRemembered } = view;
  const { enableEncryption, enableSecretLink, disableEncryption, keySlots } = session.actions;
  return (
    <div {...panelPart(PANEL_ROW.encryption)} className="contents">
      {!changes ? (
        <p className="text-sm">
          {t.encryption.opensWith}: {encryptionSummary}
        </p>
      ) : held ? (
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
      {changes && holdsLinks && (
        <p className="text-xs text-muted-foreground">{t.encryption.linksRenewed}</p>
      )}
      {/* The key of the slot it was opened through: a passphrase's or a link's. */}
      {held && (
        <div className="border-t border-border pt-3">
          <RememberKeyToggle
            on={keyRemembered}
            onChange={(on) => void session.keys.setRemembered(on)}
          />
        </div>
      )}
      {changes && held && (
        <div className="border-t border-border pt-2">
          <RemoveEncryption
            disabledReason={blockedReason}
            renewsLinks={holdsLinks}
            onDisable={disableEncryption}
          />
        </div>
      )}
    </div>
  );
}

/** The devices on the clip, offering to send each a file directly; alone, how to add one. */
export function DevicesSettings({
  settings,
  sharing,
  direct,
}: {
  settings: ClipSettings;
  sharing: ClipSettingsProps["sharing"];
  /** The page's direct transfers (`useDirectTransfers`). */
  direct: DirectTransfers;
}) {
  const t = useMessages().clip;
  const { channel, view } = settings;
  const { devices } = channel;
  return (
    <div {...panelPart(PANEL_ROW.devices)} className="contents">
      {devices.length > 0 && (
        <DeviceList
          devices={devices}
          selfKey={channel.presenceKey}
          selfIsOwner={view.clip?.isOwner ?? false}
          onSend={direct.offered ? direct.send : undefined}
          sendNote={
            direct.noWebRtc
              ? t.transfer.noWebRtc
              : direct.offered && direct.sameNetworkOnly && devices.length > 1
                ? t.transfer.noStunHint
                : null
          }
        />
      )}
      {devices.length === 1 && sharing && <AloneOnClip url={sharing.url} />}
    </div>
  );
}

/** The links of `kind` of `linkable`, a clip that can hold them: giving, copying, renewing, off. */
export function LinkSettings({
  settings,
  kind,
  linkable,
}: {
  settings: ClipSettings;
  kind: LinkKind;
  linkable: NonNullable<ClipSettings["linkable"]>;
}) {
  const { linksOf, view, waiting } = settings;
  const link = linksOf[kind];
  return (
    <div {...panelPart(LINK_ROWS[kind])} className="contents">
      <HolderLinkControl
        kind={kind}
        state={link.state}
        error={link.error}
        room={link.room}
        maxLinks={link.maxLinks}
        waitingLost={entriesOpenedByLinks(kind, linkable) ? waiting : 0}
        canManage={tabMay("manageLinks", linkable, view.held)}
        onGive={link.give}
        onGiveAnew={link.giveAnew}
        onTurnOff={link.turnOff}
      />
    </div>
  );
}
