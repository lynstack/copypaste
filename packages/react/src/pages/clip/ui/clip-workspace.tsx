"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { LinkIcon } from "@lynstack/gom-react/icons/link";
import { type ReactNode, useRef, useState } from "react";
import {
  clipAddressPath,
  clipTitle,
  tabMay,
  textOverLimit,
  type ClipAction,
} from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { pagePath, pageTitle, SHORT_SLUG_WARNING_LENGTH, takesFiles } from "#/shared/config";
import { useMessages, useSay } from "#/shared/i18n";
import { Banner, Button, CopyButton, useFileDrop } from "#/shared/ui";
import { CheckForChanges } from "./check-for-changes";
import { ClipHeader } from "./clip-header";
import { ClipSettingsPanel } from "./clip-settings-panel";
import { ClipTextField } from "./clip-text-field";
import { SaveIndicator } from "./controls";
import { AttachedFiles } from "./files/attached-files";
import { filesSummary, FilesCard } from "./files/files-card";
import { FilesJump } from "./files/files-jump";
import { useFocusWhenSharingEnds } from "./focus-when-sharing-ends";
import { useLastWords } from "./last-words";
import { BOTTOM_BAR, CLIP_CONTENT, workspace } from "./layout";
import { useSessionLinkInAddressBar } from "./link-in-address-bar";
import { liveSyncDown, useLiveSyncWords } from "./live-sync-status";
import { ClipPanelButton, useClipPanel } from "./panel/clip-panel";
import { ExpiryShort } from "./panel/expiry-card";
import { ExpiryWatch } from "./panel/expiry-watch";
import { PANEL_ROW } from "./panel/panel-rows";
import { ShareMenu } from "./panel/share-menu";
import { TypingPill } from "./panel/typing-pill";
import { PendingEntriesStrip } from "./pending-entries-strip";
import { ShortNameWarning } from "./short-name-warning";
import { RetryingStrip } from "./status-line";
import { DirectFiles, showsDirectFiles } from "./transfer/direct-files";
import { showsRow } from "./transfer/transfer-shown";
import { TransferCard } from "./transfer/transfer-views";
import { useDirectTransfers } from "./transfer/use-direct-transfers";
import { useTypingOnTouch } from "./typing-on-touch";
import { usePeerCarets } from "./use-peer-carets";
import type { useClipFiles } from "../model/files/use-clip-files";
import type { ClipSessionHandle } from "../model/session/use-clip-session";
import { useLinkSecret } from "../model/session/use-link-secret";

/**
 * A clip open to read or edit: the header (its name and status and, from `lg`, its expiry,
 * sharing and settings), then the text and files across the page (below `lg`, the settings in a
 * sheet, and a bottom bar to share the clip and open the sheet, which shows the expiry; hidden
 * while typing on a touch screen).
 */
export function ClipWorkspace({
  slug,
  handle,
  clipFiles,
  rescue,
}: {
  slug: string;
  handle: ClipSessionHandle;
  clipFiles: ReturnType<typeof useClipFiles>;
  /** The banner holding text that couldn't be saved (rescued text), if any. */
  rescue: ReactNode;
}) {
  const { uploads, uploadFiles, attachPastedText, moveTextToFile, moving, removeFile } = clipFiles;
  const { expiredFiles } = clipFiles;
  // Past it, a burned clip's files no longer download, and leave the page.
  const [burnGraceOver, setBurnGraceOver] = useState(false);
  const editorRef = useRef<HTMLElement>(null);
  const clipPanel = useClipPanel(editorRef);
  const m = useMessages();
  const say = useSay();
  const limits = useSiteLimits();
  const t = m.clip.editor;

  const { session, view, channel } = handle;
  const { phase, clip, text, files, held, burned, ended, readOnly, editing } = view;
  const direct = useDirectTransfers(handle);
  const filesCard = useRef<HTMLDivElement>(null);
  const attach = (list: File[]) => direct.attach(list, uploadFiles);

  // Unknown limits offer files: the server refuses them on a site that takes none.
  const offersFiles = limits === null || takesFiles(limits);
  const pageRef = useRef<HTMLElement>(null);
  const { dragging } = useFileDrop(pageRef, (dropped) => attach(dropped), editing && offersFiles);

  const title = pageTitle(clipTitle(slug));
  // The clip's link, whose name no request carries: what Copy link, Share and the QR code give,
  // with a secret link's secret, which the tab holds.
  const linkSecret = useLinkSecret(held);
  const link = pagePath(clipAddressPath(slug, linkSecret));
  useSessionLinkInAddressBar(slug, link);
  const shareUrl = typeof window === "undefined" ? link : `${window.location.origin}${link}`;
  const isNew = phase.kind === "new" || !clip;
  // Whoever saves a new clip first creates it, and may then do everything to it.
  const mayDo = (action: ClipAction) => isNew || tabMay(action, clip, held);
  const burnOn = clip ? clip.burnAfterRead : view.burnForNewClip;
  // Read-only once burned or ended: none of the clip's settings applies then.
  const showsPanel = !readOnly;
  // A burned or ended clip's link leads nowhere, so Copy link and Share leave with editing.
  const offersSharing = editing;
  // Stays once the clip exists, for its creator: the name is as guessable, and the banner leaving
  // on the first save would move the text being typed. Gone once encrypted, by a secret link or a
  // passphrase: its name alone then opens nothing (`canDo`).
  const encrypted = held !== null;
  const warnsShortName =
    editing && slug.length < SHORT_SLUG_WARNING_LENGTH && (isNew || clip.isOwner) && !encrypted;
  const peerCarets = usePeerCarets(handle);
  const statusProps = {
    handle,
    burnOn,
    holdsFiles: clipFiles.slots.held > 0,
    burnGraceOver,
    onBurnGraceOver: () => setBurnGraceOver(true),
    onShowDevices: () => clipPanel.showRow(PANEL_ROW.devices),
  };
  const settingsProps = {
    handle,
    may: { changeEncryption: mayDo("changeEncryption"), changeBurn: mayDo("changeBurn") },
    burnOn,
    keyChangeBlocked: clipFiles.keyChangeBlocked,
    sharing: offersSharing ? { url: shareUrl, title } : null,
  };
  const typingOnTouch = useTypingOnTouch();
  // Live sync down for long, by the server's setup or a limit of its own: the clip's changes come
  // in when the person checks, and on a free name, a clip another device created.
  const liveSyncWords = useLiveSyncWords(channel.statusAt);
  const down = liveSyncDown(handle);
  const syncsByChecking = down && !readOnly && liveSyncWords[down].checks && liveSyncWords[down];
  // Files can be attached, or some show: one stored before the site stopped taking them still
  // does. Past the burn's grace, a burned clip's files no longer download, and leave the page.
  const holdsFiles = files.length > 0 || uploads.uploads.length > 0;
  const showsAttached = !burnGraceOver && (holdsFiles || (editing && offersFiles));
  const showsDirect = showsDirectFiles(direct);
  const alone = channel.devices.every((d) => d.key === channel.presenceKey);
  const endedWords = useLastWords(ended ? t.endedTextKept(say(ended)) : "");
  useFocusWhenSharingEnds(offersSharing, editorRef);

  return (
    <main
      ref={pageRef}
      className={workspace({ bottomBar: offersSharing })}
      data-keyboard={typingOnTouch || undefined}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-sm font-medium">
          {t.dropFiles}
        </div>
      )}

      <ClipHeader
        slug={slug}
        status={statusProps}
        showsSettings={showsPanel}
        settings={settingsProps}
        panel={clipPanel}
        direct={direct}
      />

      {/* What is said of the whole clip: strips across the page, sliding open and closed. */}
      <ShortNameWarning
        slug={slug}
        open={warnsShortName}
        onOpenEncryption={() => clipPanel.showRow(PANEL_ROW.encryption)}
      />
      <RetryingStrip handle={handle} />
      <PendingEntriesStrip handle={handle} />
      <Banner
        tone="danger"
        layout="strip"
        open={burned}
        appear={false}
        icon={<FlameIcon />}
        reads={t.burned}
      >
        {t.burned}
      </Banner>
      <Banner
        tone="danger"
        layout="strip"
        open={!!ended}
        appear={false}
        icon={<AlertIcon />}
        reads={ended ? endedWords : ""}
        actions={
          text && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void session.actions.saveAsNewClip()}
            >
              {t.saveAsNew}
            </Button>
          )
        }
      >
        {endedWords}
      </Banner>

      <div className={CLIP_CONTENT}>
        <div className="flex min-w-0 flex-col gap-3">
          {rescue}

          <ClipTextField
            text={text}
            shared={session.state.doc.editor}
            readOnly={readOnly}
            onEditorElement={(el) => {
              editorRef.current = el;
            }}
            peerCarets={peerCarets}
            onSelection={(selection) => session.live.selectionChanged(selection)}
            onAttach={attach}
            onPasteTooLarge={(pasted, maxBytes) => void attachPastedText(pasted, maxBytes)}
            onMoveToFile={() => void moveTextToFile()}
            moving={moving}
            saveStatus={
              !readOnly && (
                <SaveIndicator
                  state={view.saveState}
                  notCreated={!clip}
                  tooLarge={textOverLimit(text, limits) !== null}
                  onRetry={() => void session.autosave.retryNow()}
                />
              )
            }
            checks={
              syncsByChecking && (
                <CheckForChanges
                  check={handle.checkForChanges}
                  why={syncsByChecking.inHeader ? null : syncsByChecking}
                  loadedAt={view.loadedAt}
                />
              )
            }
            overlay={
              !readOnly && <TypingPill devices={channel.devices} selfKey={channel.presenceKey} />
            }
            filesJump={
              (showsAttached || showsDirect) && (
                <FilesJump
                  target={filesCard}
                  summary={filesSummary(
                    clipFiles.slots.held,
                    uploads.uploads,
                    direct.entries.filter(showsRow),
                  )}
                />
              )
            }
          />

          <FilesCard
            ref={filesCard}
            attached={
              showsAttached && (
                <AttachedFiles
                  slug={slug}
                  files={files}
                  expiredFiles={expiredFiles}
                  slots={clipFiles.slots}
                  clipExpiresAt={clip?.expiresAt ?? null}
                  clipKey={held}
                  canEdit={editing}
                  uploads={uploads.uploads}
                  onRetryUpload={uploads.retry}
                  onCancelUpload={uploads.cancel}
                  onDelete={removeFile}
                  onAttach={editing && offersFiles ? attach : undefined}
                  dropping={dragging}
                />
              )
            }
            direct={showsDirect && <DirectFiles direct={direct} alone={alone} />}
          />
        </div>
      </div>

      {showsPanel && !clipPanel.wide && (
        <ClipSettingsPanel {...settingsProps} panel={clipPanel} direct={direct} />
      )}
      {offersSharing && (
        <div className={BOTTOM_BAR}>
          <CopyButton
            label={t.copyLink}
            value={shareUrl}
            icon={LinkIcon}
            variant="default"
            size="md"
            className="min-w-0 flex-1"
          />
          <ShareMenu url={shareUrl} title={title} side="top" large />
          {showsPanel && !clipPanel.wide && (
            <ClipPanelButton state={clipPanel}>
              {clip && <ExpiryShort expiresAt={clip.expiresAt} />}
            </ClipPanelButton>
          )}
        </div>
      )}
      {clip && showsPanel && (
        <ExpiryWatch expiresAt={clip.expiresAt} onExpire={() => void session.expiry.confirm()} />
      )}
      <TransferCard direct={direct} channel={channel} url={shareUrl} panel={clipPanel} />
    </main>
  );
}
