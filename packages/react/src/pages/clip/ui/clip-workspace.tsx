"use client";

import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { canDo, clipLinkPath, clipTitle, type ClipAction } from "#/entities/clip";
import { pagePath, pageTitle, SHORT_SLUG_WARNING_LENGTH } from "#/shared/config";
import { linkSecretOf } from "#/shared/crypto";
import { richText, useMessages, useSay } from "#/shared/i18n";
import { Banner, Button, CopyButton, LinkIcon, useFileDrop } from "#/shared/ui";
import { ClipSettingsPanel } from "./clip-settings-panel";
import { ClipTextField } from "./clip-text-field";
import { FilePanel } from "./files/file-panel";
import { BOTTOM_BAR, CLIP_NAME, workspace } from "./layout";
import { useSessionLinkInAddressBar } from "./link-in-address-bar";
import { ClipPanelButton, useClipPanel } from "./panel/clip-panel";
import { PresenceLine } from "./panel/presence-line";
import { ShareMenu } from "./panel/share-menu";
import { StatusLine } from "./status-line";
import { usePeerCarets } from "./use-peer-carets";
import type { useClipFiles } from "../model/files/use-clip-files";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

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
 * A clip open to read or edit: the top bar, the status line, the text and files, and the panel
 * of settings beside them (a sheet on narrower screens).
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
  /** The banner holding words that couldn't be saved, if any. */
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
  const t = m.clip.editor;

  const { session, view, channel } = handle;
  const { phase, clip, text, files, key: cryptoKey, burned, ended, readOnly, editing } = view;
  const { dragging, dropTarget } = useFileDrop((dropped) => void uploadFiles(dropped), editing);

  const title = pageTitle(clipTitle(slug));
  // The clip's link, whose name no request carries: what Copy link, Share and the QR code give,
  // with a secret link's secret, which the tab holds.
  const link = pagePath(clipLinkPath(slug, linkSecretOf(view.keySource)));
  useSessionLinkInAddressBar(slug, link);
  const shareUrl = typeof window === "undefined" ? link : `${window.location.origin}${link}`;
  const isNew = phase.kind === "new" || !clip;
  // Whoever saves a new clip first creates it, and may then do everything to it.
  const mayDo = (action: ClipAction) => isNew || canDo(action, clip, clip.isOwner);
  const burnOn = clip ? clip.burnAfterRead : view.burnForNewClip;
  // Read-only once burned or ended: nothing in the panel applies then.
  const showsPanel = !readOnly;
  // A burned or ended clip's link leads nowhere, so Copy link and Share leave with editing.
  const offersSharing = editing;
  // Stays once the clip exists, for its creator: the name is as guessable, and the banner leaving
  // on the first save would move the text being typed. Gone under a secret link, which its name
  // alone doesn't open.
  const underSecretLink = linkSecretOf(view.keySource) !== null;
  const warnsShortName =
    editing &&
    slug.length < SHORT_SLUG_WARNING_LENGTH &&
    (isNew || clip.isOwner) &&
    !underSecretLink;
  const peerCarets = usePeerCarets(handle);
  useFocusWhenSharingEnds(offersSharing, editorRef);

  return (
    <main className={workspace({ bottomBar: offersSharing })} {...dropTarget}>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-sm font-medium">
          {t.dropFiles}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <h1 className={CLIP_NAME}>
          <span className="text-muted-foreground">#</span>
          {slug}
        </h1>
        {/* On phones these sit in the bar at the bottom, within a thumb's reach. */}
        {offersSharing && (
          <div className="flex items-center gap-2 max-sm:hidden">
            <CopyButton label={t.copyLink} value={shareUrl} icon={<LinkIcon />} variant="default" />
            <ShareMenu url={shareUrl} title={title} />
          </div>
        )}
        {showsPanel && !clipPanel.wide && <ClipPanelButton state={clipPanel} />}
      </div>

      <StatusLine
        handle={handle}
        burnOn={burnOn}
        holdsFiles={clipFiles.slots.held > 0}
        burnGraceOver={burnGraceOver}
        onBurnGraceOver={() => setBurnGraceOver(true)}
        focusWhenGone={editorRef}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-3">
          {warnsShortName && (
            <Banner>{richText(t.shortName, { name: <code>{clipTitle(slug)}</code> })}</Banner>
          )}

          {burned && <Banner tone="danger">{t.burned}</Banner>}

          {ended && (
            <Banner tone="danger">
              <span>{t.endedTextKept(say(ended))}</span>
              {text && (
                <Button variant="outline" onClick={() => void session.actions.saveAsNewClip()}>
                  {t.saveAsNew}
                </Button>
              )}
            </Banner>
          )}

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
            files={
              !burnGraceOver && (
                <FilePanel
                  slug={slug}
                  files={files}
                  expiredFiles={expiredFiles}
                  slots={clipFiles.slots}
                  clipExpiresAt={clip?.expiresAt ?? null}
                  cryptoKey={cryptoKey}
                  canEdit={editing}
                  uploads={uploads.uploads}
                  onRetryUpload={uploads.retry}
                  onCancelUpload={uploads.cancel}
                  onPick={(list) => void uploadFiles(list)}
                  onDelete={removeFile}
                />
              )
            }
          />
          {!readOnly && <PresenceLine devices={channel.devices} selfKey={channel.presenceKey} />}
        </div>

        {showsPanel && (
          <ClipSettingsPanel
            handle={handle}
            panel={clipPanel}
            may={{ changeEncryption: mayDo("changeEncryption"), changeBurn: mayDo("changeBurn") }}
            burnOn={burnOn}
            keyChangeBlocked={clipFiles.keyChangeBlocked}
          />
        )}
      </div>

      {offersSharing && (
        <div className={BOTTOM_BAR}>
          <CopyButton
            label={t.copyLink}
            value={shareUrl}
            icon={<LinkIcon />}
            variant="default"
            className="flex-1"
          />
          <ShareMenu url={shareUrl} title={title} side="top" triggerClassName="flex-1" />
        </div>
      )}
    </main>
  );
}
