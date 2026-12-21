"use client";

import type { ComponentProps } from "react";
import { tabMay } from "#/entities/clip";
import { ClipName } from "./clip-name";
import { BurnButton, EncryptionButton, MoreButton } from "./header-settings";
import { ShareSplitButton } from "./header-share";
import { CLIP_HEADER, CLIP_HEADER_ACTIONS, CLIP_HEADER_BODY, CLIP_HEADER_LINE } from "./layout";
import type { useClipPanel } from "./panel/clip-panel";
import { ExpiryChip } from "./panel/expiry-chip";
import { PanelDraftsContext } from "./panel/panel-drafts";
import { DevicesSettings } from "./panel/settings-controls";
import { useClipSettings, type ClipSettingsProps } from "./panel/use-clip-settings";
import { ClipNameMarks, StatusPills } from "./status-line";
import type { DirectTransfers } from "./transfer/use-direct-transfers";

type HeaderProps = {
  slug: string;
  /** `StatusPills`' props, burn after read's among them. */
  status: Omit<ComponentProps<typeof StatusPills>, "compact">;
  /** Whether the clip's settings apply: they show once the clip is neither burned nor ended. */
  showsSettings: boolean;
  settings: ClipSettingsProps;
  panel: ReturnType<typeof useClipPanel>;
  /** The page's direct transfers (`useDirectTransfers`). */
  direct: DirectTransfers;
};

/**
 * The band over the clip: its name with its status on one line. From `lg` (`panel.wide`) the
 * clip's settings follow at the line's end (`WideActions`). Below `lg` the bottom bar and its
 * sheet hold those, and encrypted and burn after read are marks after the name.
 */
export function ClipHeader(props: HeaderProps) {
  const { slug, status, panel } = props;
  return (
    <header className={CLIP_HEADER}>
      <div className={CLIP_HEADER_BODY}>
        {panel.wide ? (
          <PanelDraftsContext value={panel.drafts}>
            <WideHeader {...props} />
          </PanelDraftsContext>
        ) : (
          <div className={CLIP_HEADER_LINE}>
            <ClipName slug={slug} />
            <ClipNameMarks encrypted={!!status.handle.view.held} burnOn={status.burnOn} />
            {/* Whole beside a long name, which gives way first; cut short only past most of
                the line, where several statuses show at once. */}
            <span className="ml-auto flex max-w-[65%] min-w-0 shrink-0 justify-end">
              <StatusPills {...status} compact />
            </span>
          </div>
        )}
      </div>
    </header>
  );
}

/**
 * The band's line from `lg`: the name and status, live sync's badge opening the devices; then,
 * while the settings apply (`showsSettings`), encryption and burn after read (each a button for
 * whoever may change it, else a badge while it is on), the clip's expiry once it exists, a rule,
 * Copy link with the other ways to share, and More, which deletes the clip once it exists.
 */
function WideHeader({ slug, status, showsSettings, settings: props, panel, direct }: HeaderProps) {
  const settings = useClipSettings(props, panel.openRow);
  const { session, view } = settings;
  const { clip, held } = view;
  const { may, burnOn, sharing } = props;
  return (
    <>
      <div className={CLIP_HEADER_LINE}>
        <ClipName slug={slug} />
        <StatusPills
          {...status}
          settingsShown={showsSettings}
          devicesPanel={{
            panel,
            content: <DevicesSettings settings={settings} sharing={sharing} direct={direct} />,
          }}
        />
      </div>
      {showsSettings && (
        <div className={CLIP_HEADER_ACTIONS}>
          {(may.changeEncryption || held) && (
            <EncryptionButton settings={settings} panel={panel} changes={may.changeEncryption} />
          )}
          <BurnButton
            panel={panel}
            changes={may.changeBurn}
            on={burnOn}
            onChange={(on) => void session.actions.setBurn(on)}
          />
          {clip && (
            <ExpiryChip
              panel={panel}
              expiresAt={clip.expiresAt}
              keptDays={clip.keptDays}
              canChangeLifetime={tabMay("changeLifetime", clip, held)}
              onExtend={session.actions.extend}
              onLifetime={session.actions.setLifetime}
            />
          )}
          {sharing && (
            <>
              <span aria-hidden className="h-6 w-px bg-border" />
              <ShareSplitButton
                settings={settings}
                panel={panel}
                url={sharing.url}
                title={sharing.title}
              />
            </>
          )}
          {clip && <MoreButton panel={panel} onDelete={session.actions.destroy} />}
        </div>
      )}
    </>
  );
}
