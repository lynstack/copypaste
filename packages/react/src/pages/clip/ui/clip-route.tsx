"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { preconnect } from "react-dom";
import { clipInLocation, clipTitle, type ClipLocation, type NoClipReason } from "#/entities/clip";
import { pagePath, pageTitle } from "#/shared/config";
import { richText, useMessages } from "#/shared/i18n";
import { Link, subscribeToLocation } from "#/shared/navigation";
import { realtimeToPreconnect } from "#/shared/realtime";
import { buttonVariants, StatusScreen, UnlinkIcon } from "#/shared/ui";
import { ClipEditor } from "./clip-editor";
import { ClipSkeleton } from "./clip-skeleton";
import { useLocationLinkAsWritten } from "./link-in-address-bar";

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

  return (
    <>
      <title>{pageTitle(clipTitle(shown.name))}</title>
      <ClipEditor key={shown.name} slug={shown.name} linkSecret={shown.secret} />
    </>
  );
}
