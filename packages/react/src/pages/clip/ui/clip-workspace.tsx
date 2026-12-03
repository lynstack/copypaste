"use client";

import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { clipLinkPath, clipTitle, tabMay, textOverLimit, type ClipAction } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { pagePath, pageTitle, SHORT_SLUG_WARNING_LENGTH } from "#/shared/config";
import { useMessages, useSay } from "#/shared/i18n";
import {
  AlertIcon,
  Banner,
  Button,
  CopyButton,
  FlameIcon,
  LinkIcon,
  Reveal,
  useFileDrop,
} from "#/shared/ui";
import { ClipSettingsPanel } from "./clip-settings-panel";
import { ClipTextField } from "./clip-text-field";
import { SaveIndicator } from "./controls";
import { FilePanel } from "./files/file-panel";
import { useLastWords } from "./last-words";
import {
  BOTTOM_BAR,
  CHIP_ROW,
  CLIP_CONTENT,
  CLIP_HEADER,
  CLIP_HEADER_BODY,
  CLIP_NAME,
  workspace,
} from "./layout";
import { useSessionLinkInAddressBar } from "./link-in-address-bar";
import { ClipPanelButton, useClipPanel } from "./panel/clip-panel";
import { ExpiryChip } from "./panel/expiry-card";
import { PANEL_ROW } from "./panel/panel-rows";
import { ShareCard } from "./panel/share-card";
import { ShareMenu } from "./panel/share-menu";
import { TypingPill } from "./panel/typing-pill";
import { PendingEntriesStrip } from "./pending-entries-strip";
import { ShortNameWarning } from "./short-name-warning";
import { ClipNameMarks, RetryingStrip, StatusPills } from "./status-line";
import { usePeerCarets } from "./use-peer-carets";
import type { useClipFiles } from "../model/files/use-clip-files";
import type { ClipSessionHandle } from "../model/session/use-clip-session";
import { useLinkSecret } from "../model/session/use-link-secret";

/**
 * Gives focus to the text when the clip ends (burned or deleted) while Copy link, Share or its
 * panel held it: they leave with the clip's link, and focus would drop to the body. Only on
 * that change, so a page that opens ended doesn't take focus.
 */
function useFocusWhenSharingEnds(sharing: boolean, editorRef: RefObject<HTMLElement | null>) {
  const wasSharing = useRef(sharing);
  // A layout effect, so focus moves before the browser paints the page without them.
  useLayoutEffect(() => {
    const ended = wasSharing.current && !sharing;
    wasSharing.current = sharing;
    if (ended && document.activeElement === document.body) editorRef.current?.focus();
  }, [sharing, editorRef]);
}

/**
 * A clip open to read or edit: its name with its status, the text and files, and beside them its
 * link and the panel of settings (below `lg`, a sheet, and a bottom bar to share the clip).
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
  const { dragging, dropTarget } = useFileDrop((dropped) => void uploadFiles(dropped), editing);

  const title = pageTitle(clipTitle(slug));
  // The clip's link, whose name no request carries: what Copy link, Share and the QR code give,
  // with a secret link's secret, which the tab holds.
  const linkSecret = useLinkSecret(held);
  const link = pagePath(clipLinkPath(slug, linkSecret));
  useSessionLinkInAddressBar(slug, link);
  const shareUrl = typeof window === "undefined" ? link : `${window.location.origin}${link}`;
  const isNew = phase.kind === "new" || !clip;
  // Whoever saves a new clip first creates it, and may then do everything to it.
  const mayDo = (action: ClipAction) => isNew || tabMay(action, clip, held);
  const burnOn = clip ? clip.burnAfterRead : view.burnForNewClip;
  // Read-only once burned or ended: nothing in the panel applies then.
  const showsPanel = !readOnly;
  // A burned or ended clip's link leads nowhere, so Copy link and Share leave with editing.
  const offersSharing = editing;
  // Stays once the clip exists, for its creator: the name is as guessable, and the banner leaving
  // on the first save would move the text being typed. Gone under a secret link, which its name
  // alone doesn't open.
  const underSecretLink = linkSecret !== null;
  const warnsShortName =
    editing &&
    slug.length < SHORT_SLUG_WARNING_LENGTH &&
    (isNew || clip.isOwner) &&
    !underSecretLink;
  const peerCarets = usePeerCarets(handle);
  const statusProps = {
    handle,
    burnOn,
    holdsFiles: clipFiles.slots.held > 0,
    burnGraceOver,
    onBurnGraceOver: () => setBurnGraceOver(true),
    onShowDevices: () => clipPanel.showRow(PANEL_ROW.devices),
  };
  // A phone's row of chips holds the panel's button, or once burned, that it was: an ended clip
  // has neither, and the row slides closed as the strip saying so opens.
  const showsChipRow = showsPanel || burned;
  const endedWords = useLastWords(ended ? t.endedTextKept(say(ended)) : "");
  useFocusWhenSharingEnds(offersSharing, editorRef);

  return (
    <main className={workspace({ bottomBar: offersSharing })} {...dropTarget}>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-sm font-medium">
          {t.dropFiles}
        </div>
      )}

      <header className={CLIP_HEADER}>
        <div className={CLIP_HEADER_BODY}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className={CLIP_NAME}>
              <span className="text-muted-foreground">#</span>
              {slug}
            </h1>
            {clipPanel.wide ? (
              <StatusPills {...statusProps} />
            ) : (
              <ClipNameMarks encrypted={!!view.held} burnOn={burnOn} />
            )}
          </div>
          {/* Below `lg` the panel is a sheet: these open it, the expiry its one place shown. */}
          {!clipPanel.wide && (
            <Reveal open={showsChipRow} appear={false}>
              <div className={CHIP_ROW}>
                <StatusPills {...statusProps} compact />
                {showsPanel && (
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    {clip && (
                      <span className="flex transition-opacity duration-150 starting:opacity-0">
                        <ExpiryChip expiresAt={clip.expiresAt} onOpen={clipPanel.open} />
                      </span>
                    )}
                    <ClipPanelButton state={clipPanel} />
                  </div>
                )}
              </div>
            </Reveal>
          )}
        </div>
      </header>

      {/* What is said of the whole clip: strips across the page, sliding open and closed. */}
      <ShortNameWarning
        slug={slug}
        open={warnsShortName}
        onTurnOn={() => clipPanel.showRow(PANEL_ROW.encryption)}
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
              size="chip"
              shape="pill"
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
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
          <div className="flex min-w-0 flex-col gap-3">
            {rescue}

            <ClipTextField
              slug={slug}
              text={text}
              shared={session.state.doc.editor}
              readOnly={readOnly}
              onEditorElement={(el) => {
                editorRef.current = el;
              }}
              peerCarets={peerCarets}
              onSelection={(selection) => session.live.selectionChanged(selection)}
              onAttach={(list) => void uploadFiles(list)}
              onPasteTooLarge={(pasted, maxBytes) => void attachPastedText(pasted, maxBytes)}
              onMoveToFile={() => void moveTextToFile()}
              moving={moving}
              attach={
                editing
                  ? {
                      taken: clipFiles.slots.taken,
                      empty: files.length === 0 && uploads.uploads.length === 0,
                    }
                  : undefined
              }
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
              overlay={
                !readOnly && <TypingPill devices={channel.devices} selfKey={channel.presenceKey} />
              }
              files={
                !burnGraceOver && (
                  <FilePanel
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
                  />
                )
              }
            />
          </div>

          {showsPanel && (
            // Beside the text from `lg`; below it the panel is a sheet, and the phone's bottom bar
            // shares the clip.
            <div className="contents lg:flex lg:flex-col lg:gap-4">
              {offersSharing && clipPanel.wide && <ShareCard url={shareUrl} title={title} />}
              <ClipSettingsPanel
                handle={handle}
                panel={clipPanel}
                may={{
                  changeEncryption: mayDo("changeEncryption"),
                  changeBurn: mayDo("changeBurn"),
                }}
                burnOn={burnOn}
                keyChangeBlocked={clipFiles.keyChangeBlocked}
                sharing={offersSharing ? { url: shareUrl, title } : null}
              />
            </div>
          )}
        </div>
      </div>

      {offersSharing && (
        <div className={BOTTOM_BAR}>
          <CopyButton
            label={t.copyLink}
            value={shareUrl}
            icon={<LinkIcon />}
            variant="default"
            size="lg"
            shape="large"
            className="flex-1"
          />
          <ShareMenu url={shareUrl} title={title} side="top" large />
        </div>
      )}
    </main>
  );
}
