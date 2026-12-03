"use client";

import { useState } from "react";
import type { KeySlot } from "#/shared/api";
import { Notices } from "#/shared/ui";
import { ClipScreenBoundary } from "./clip-screen-boundary";
import {
  GoneScreen,
  LinkKeyScreen,
  LoadErrorScreen,
  LockedScreen,
  SealedScreen,
} from "./clip-screens";
import { ClipSkeleton } from "./clip-skeleton";
import { ClipWorkspace } from "./clip-workspace";
import { LockedDraftBanner, LockedDraftStatus, RescueBanner } from "./controls";
import { NoticeHostContext } from "./panel/notice-host";
import { useClipFiles } from "../model/files/use-clip-files";
import { useClipSession, type ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * Loads, edits, autosaves and live-syncs one clip, or shows its full-screen state. Render it with
 * `key={slug}` so another clip starts from fresh state. `linkSecret`: the secret the page's link
 * carries after the name (null: none), which may change while it shows.
 */
export function ClipEditor(props: { slug: string; linkSecret?: string | null }) {
  // Each opening of the name: a page shown again after its clip is gone opens it afresh.
  const [opening, setOpening] = useState(0);
  return <ClipEditorSession key={opening} {...props} reopen={() => setOpening((n) => n + 1)} />;
}

function ClipEditorSession({
  slug,
  linkSecret = null,
  reopen,
}: {
  slug: string;
  linkSecret?: string | null;
  reopen: () => void;
}) {
  const handle = useClipSession(slug, linkSecret, reopen);
  const clipFiles = useClipFiles(handle.session, handle.view);
  const { view, session } = handle;
  // Where the notices show while the clip's sheet is open over the page (null: none).
  const [noticeHost, setNoticeHost] = useState<HTMLElement | null>(null);
  // Toasts sit on top of every screen, so a notice raised on any of them is seen; above the
  // bar of Copy link and Share below `lg` while it shows, which is while the clip can be edited.
  return (
    <NoticeHostContext value={setNoticeHost}>
      <ClipScreenBoundary text={view.text}>
        <ClipScreen
          slug={slug}
          handle={handle}
          clipFiles={clipFiles}
          linkCarriesKey={linkSecret !== null}
        />
      </ClipScreenBoundary>
      <LockedDraftStatus shown={view.lockedDraft} />
      <Notices
        notices={view.notices}
        onDismiss={session.state.dismissNotice}
        raised={view.editing}
        inside={noticeHost}
      />
    </NoticeHostContext>
  );
}

/**
 * Whether `clip` is encrypted under a key only its secret links open: it has no passphrase slot,
 * so the page asks for the full link, never a passphrase.
 */
const opensOnlyByLink = (clip: { encrypted: boolean; keySlots?: readonly KeySlot[] } | null) =>
  !!clip?.encrypted && !(clip.keySlots ?? []).some((slot) => slot.kind === "passphrase");

function ClipScreen({
  slug,
  handle,
  clipFiles,
  linkCarriesKey,
}: {
  slug: string;
  handle: ClipSessionHandle;
  clipFiles: ReturnType<typeof useClipFiles>;
  /** The page's link carries a secret link's key after the name. */
  linkCarriesKey: boolean;
}) {
  const { session, view } = handle;
  const { phase, burned, rescued, readOnly, lockedDraft } = view;
  const { reveal, unlock } = session.actions;
  const dismissRescued = () => session.state.setRescued(null);

  if (phase.kind === "loading") return <ClipSkeleton slug={slug} />;

  // Shown on every screen but the skeleton, so the rescued text can still be copied.
  const rescue = (
    <>
      <RescueBanner rescued={rescued} onDismiss={dismissRescued} />
      <LockedDraftBanner
        shown={lockedDraft}
        onUnlock={(passphrase) => session.drafts.locked.unlock(passphrase)}
        onDiscard={() => session.drafts.locked.discard()}
      />
    </>
  );
  if (phase.kind === "error") {
    return <LoadErrorScreen message={phase.message}>{rescue}</LoadErrorScreen>;
  }
  if (phase.kind === "gone") return <GoneScreen reason={phase.reason}>{rescue}</GoneScreen>;
  // Under a key only secret links open, no passphrase: the link without its secret, or another.
  const waitsOnLinkKey =
    phase.kind === "locked" && opensOnlyByLink({ encrypted: true, keySlots: phase.on.slots });
  if (waitsOnLinkKey) return <LinkKeyScreen wrong={linkCarriesKey}>{rescue}</LinkKeyScreen>;
  if (phase.kind === "locked") {
    return (
      // Keys aimed at text that just locked must not reach the passphrase field.
      <LockedScreen
        // A clip made again, or re-keyed, asks afresh: nothing typed for the one before stays.
        key={`${phase.on.createdAt}:${phase.on.keyId}`}
        burned={burned}
        canRemember={!readOnly}
        focusPassphrase={!phase.interrupted}
        onUnlock={unlock}
      >
        {rescue}
      </LockedScreen>
    );
  }
  if (phase.kind === "sealed") {
    return (
      <SealedScreen
        // A clip made again, or re-keyed, asks afresh: nothing typed for the one before stays.
        key={`${phase.clip.createdAt}:${phase.clip.keyId ?? ""}`}
        onReveal={reveal}
      >
        {rescue}
      </SealedScreen>
    );
  }

  return <ClipWorkspace slug={slug} handle={handle} clipFiles={clipFiles} rescue={rescue} />;
}
