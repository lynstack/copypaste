"use client";

import { UnlinkIcon } from "@lynstack/gom-react/icons/unlink";
import { type ReactNode, useSyncExternalStore } from "react";
import { preconnect } from "react-dom";
import {
  clipInLocation,
  clipTitle,
  type ClipLocation,
  type HeldLink,
  type LinkKind,
  type NoClipReason,
} from "#/entities/clip";
import { pagePath, pageTitle } from "#/shared/config";
import { richText, useMessages } from "#/shared/i18n";
import { Link, subscribeToLocation } from "#/shared/navigation";
import { realtimeToPreconnect } from "#/shared/realtime";
import { buttonVariants, StatusScreen } from "#/shared/ui";
import { ClipEditor } from "./clip-editor";
import { ClipSkeleton } from "./clip-skeleton";
import { useLocationLinkAsWritten } from "./link-in-address-bar";
import { ReaderView } from "./reader-view";
import { SenderView } from "./sender-view";

/** The clip a page's URL names (`clipInLocation`). */
function clipInHref(href: string): ClipLocation {
  const url = new URL(href);
  return clipInLocation(url.pathname, url.hash);
}

/**
 * Why a URL names no clip, worded: a malformed name, a link this version can't read, or a
 * secret cut short.
 */
function NoClipScreen({ reason }: { reason: NoClipReason }) {
  const m = useMessages();
  const screens: Record<NoClipReason, { title: string; heading: string; body: ReactNode }> = {
    malformed: {
      ...m.clip.invalidName,
      body: richText(m.clip.invalidName.body, { example: <code>{m.common.exampleClipName}</code> }),
    },
    unsupported: m.clip.newerLink,
    incomplete: m.clip.incompleteLink,
  };
  const t = screens[reason];
  return (
    <>
      <title>{pageTitle(t.title)}</title>
      <StatusScreen
        icon={<UnlinkIcon />}
        title={t.heading}
        description={t.body}
        actions={
          <Link href={pagePath("/")} className={buttonVariants()}>
            {m.common.createClip}
          </Link>
        }
      />
    </>
  );
}

/**
 * What a link's holder sees, by the link's kind: a read-only link's reader the clip; a write-only
 * link's sender a page to send into it by.
 */
const HOLDER_VIEWS: Record<LinkKind, (link: HeldLink) => ReactNode> = {
  read: ({ secret, encrypted }) => (
    <ReaderView key={secret} secret={secret} encrypted={encrypted} />
  ),
  write: ({ secret, encrypted }) => (
    <SenderView key={`${secret}.${encrypted}`} secret={secret} encrypted={encrypted} />
  ),
};

/**
 * Shows the clip the URL names, read on the client: another clip's link differs only in its
 * fragment, so the route follows the location (`subscribeToLocation`) rather than remounting.
 */
export function ClipRoute() {
  // The editor opens a websocket to the realtime server: start its handshake early.
  const realtimeOrigin = realtimeToPreconnect();
  if (realtimeOrigin) preconnect(realtimeOrigin);
  // Null on the server, which has no URL to read: the static shell shows the skeleton.
  const href = useSyncExternalStore<string | null>(
    subscribeToLocation,
    () => window.location.href,
    () => null,
  );
  useLocationLinkAsWritten(href);

  if (href === null) return <ClipSkeleton />;
  const shown = clipInHref(href);
  if (shown.form === "invalid") return <NoClipScreen reason={shown.reason} />;
  if (shown.form === "holder") return HOLDER_VIEWS[shown.kind](shown);

  return (
    <>
      <title>{pageTitle(clipTitle(shown.name))}</title>
      <ClipEditor key={shown.name} slug={shown.name} linkSecret={shown.secret} />
    </>
  );
}
