"use client";

import { BurnToggle, canDo } from "#/entities/clip";
import { linkSecretOf } from "#/shared/crypto";
import { useMessages } from "#/shared/i18n";
import { ConfirmDeleteButton } from "#/shared/ui";
import { ClipPanel, PanelSection, type useClipPanel } from "./panel/clip-panel";
import { EncryptionControl } from "./panel/encryption-control";
import { ExpiryOptions } from "./panel/expiry";
import { RememberKeyToggle } from "./panel/remember-key-toggle";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * The clip's settings beside the text (a sheet on narrower screens): encryption, keeping its key
 * and burn after read, each as `may` allows; once the clip exists, its expiry and Delete.
 */
export function ClipSettingsPanel({
  handle,
  panel,
  may,
  burnOn,
  keyChangeBlocked,
}: {
  handle: ClipSessionHandle;
  panel: ReturnType<typeof useClipPanel>;
  /** What this tab may change of the clip, or of the clip it is about to make. */
  may: { changeEncryption: boolean; changeBurn: boolean };
  /** Burn after read is on, or chosen for the clip about to be made. */
  burnOn: boolean;
  /** Files keep the key from changing: they were sealed under it. */
  keyChangeBlocked: boolean;
}) {
  const m = useMessages();
  const t = m.clip.editor;
  const { session, view } = handle;
  const { clip, key: cryptoKey, keyRemembered } = view;
  const { enableEncryption, enableSecretLink, disableEncryption } = session.actions;
  const { setBurn, extend, setLifetime, destroy } = session.actions;
  return (
    <ClipPanel state={panel}>
      {/* First: the expiry and Delete show once the clip exists, below what was there. */}
      {(may.changeEncryption || may.changeBurn || cryptoKey) && (
        <PanelSection title={m.clip.panel.security}>
          {may.changeEncryption && (
            <EncryptionControl
              encrypted={!!cryptoKey}
              disabledReason={keyChangeBlocked ? t.removeFilesToEncrypt : null}
              onEnable={enableEncryption}
              onEnableSecretLink={enableSecretLink}
              onDisable={disableEncryption}
            />
          )}
          {/* A secret link's key opens the clip with its link alone: no device keeps it. */}
          {cryptoKey && linkSecretOf(view.keySource) === null && (
            <RememberKeyToggle
              on={keyRemembered}
              onChange={(on) => void session.keys.setRemembered(on)}
            />
          )}
          {may.changeBurn && <BurnToggle on={burnOn} onToggle={() => void setBurn(!burnOn)} />}
        </PanelSection>
      )}
      {clip && (
        <PanelSection title={m.clip.panel.expiry}>
          <ExpiryOptions
            expiresAt={clip.expiresAt}
            keptDays={clip.keptDays}
            canChangeLifetime={canDo("changeLifetime", clip, clip.isOwner)}
            onExtend={extend}
            onLifetime={setLifetime}
          />
        </PanelSection>
      )}
      {clip && (
        <PanelSection>
          <ConfirmDeleteButton
            label={t.delete}
            confirmLabel={t.confirmDelete}
            onConfirm={destroy}
          />
        </PanelSection>
      )}
    </ClipPanel>
  );
}
