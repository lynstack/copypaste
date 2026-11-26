"use client";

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
import { useClipFiles } from "../model/files/use-clip-files";
import { useClipSession, type ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * Loads, edits, autosaves and live-syncs one clip, or shows its full-screen state. Render it with
 * `key={slug}` so another clip starts from fresh state. `linkSecret`: the secret the page's link
 * carries after the name (null: none), which may change while it shows.
 */
export function ClipEditor({
  slug,
  linkSecret = null,
}: {
  slug: string;
  linkSecret?: string | null;
}) {
  const handle = useClipSession(slug, linkSecret);
  const clipFiles = useClipFiles(handle.session, handle.view);
  const { view, session } = handle;
  // Toasts sit on top of every screen, so a notice raised on any of them is seen; above the
  // phone's bar of Copy link and Share while it shows, which is while the clip can be edited.
  return (
    <>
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
      />
    </>
  );
}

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
  const { reveal, revealWithPassphrase, unlock } = session.actions;
  const dismissRescued = () => session.state.setRescued(null);

  if (phase.kind === "loading") return <ClipSkeleton slug={slug} />;

  // Shown on every screen but the skeleton, so the words can still be copied.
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
  // Under a secret link's key, which no passphrase opens: the link without it, or another key.
  const waitsOnLinkKey =
    (phase.kind === "locked" && view.serverClip?.keyKind === "link") ||
    (phase.kind === "sealed" && phase.clip.keyKind === "link" && !phase.keyAtHand);
  if (waitsOnLinkKey) return <LinkKeyScreen wrong={linkCarriesKey}>{rescue}</LinkKeyScreen>;
  if (phase.kind === "locked") {
    return (
      // Keys aimed at text that just locked must not land in the passphrase field.
      <LockedScreen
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
        key={`${phase.clip.createdAt}:${phase.clip.salt ?? ""}`}
        askPassphrase={phase.clip.encrypted && !phase.keyAtHand}
        onReveal={reveal}
        onRevealWithPassphrase={revealWithPassphrase}
      >
        {rescue}
      </SealedScreen>
    );
  }

  return <ClipWorkspace slug={slug} handle={handle} clipFiles={clipFiles} rescue={rescue} />;
}
