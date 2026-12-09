"use client";

import { useEffect } from "react";
import { clipInLocation, clipAddressPath } from "#/entities/clip";
import { pagePath } from "#/shared/config";
import { replaceLocation } from "#/shared/navigation";

/**
 * Writes the clip address `link` (`pagePath(clipAddressPath(…))`) in the address bar in place of
 * the path and fragment there, unless it holds them already. Keeps the query, which the page reads
 * on its own (`?lang=`).
 */
function showLinkInAddressBar(link: string) {
  const shown = new URL(link, window.location.href);
  shown.search = window.location.search;
  const holdsLink = window.location.href === shown.href;
  if (!holdsLink) replaceLocation(shown.pathname + shown.search + shown.hash);
}

/**
 * Writes the link the address bar names, with its own secret, as the app writes it: in place of
 * a fragment, page segment or base path in capitals, or an escaped fragment, so it is copied and
 * bookmarked as one. Does nothing where the location names no clip, or names it by a read-only
 * link. `rerunOnHref` only reruns it: it reads the location when it runs, as a page the router
 * shows again runs it with a stale one.
 */
export function useLocationLinkAsWritten(rerunOnHref: string | null) {
  useEffect(() => {
    const shown = clipInLocation(window.location.pathname, window.location.hash);
    // A read-only link is as it was written: it names no clip to write the link of.
    if (shown.form !== "link") return;
    showLinkInAddressBar(pagePath(clipAddressPath(shown.name, shown.secret)));
  }, [rerunOnHref]);
}

/**
 * Writes `link`, the clip `slug`'s link with the secret the session holds, as Copy link gives
 * it, in the address bar: once a secret link is turned on, or off, the address bar holds the link
 * that opens the clip. Leaves another clip's link alone, reading the location when it runs: a
 * page the router shows again runs it with a stale one.
 */
export function useSessionLinkInAddressBar(slug: string, link: string) {
  useEffect(() => {
    const shown = clipInLocation(window.location.pathname, window.location.hash);
    const namesThisClip = shown.form === "link" && shown.name === slug;
    if (namesThisClip) showLinkInAddressBar(link);
  }, [slug, link]);
}
