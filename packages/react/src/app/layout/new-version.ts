"use client";

import { useEffect, useState } from "react";
import { fetchAppVersion, onServerMayBeNewer } from "#/shared/api";

/** How long a shown tab goes between asking which deployment the site runs. */
export const VERSION_CHECK_MS = 30 * 60_000;
/** How often a shown tab looks whether a check is due; looking costs no request. */
const DUE_POLL_MS = 60_000;
/** How soon after the last check an unreadable response asked for, such a response asks again. */
export const MAY_BE_NEWER_GAP_MS = 60_000;

/**
 * Asks the server which deployment it runs, at most once every `VERSION_CHECK_MS` and only while
 * the tab is shown, and when the tab meets a response it can't make out (`onServerMayBeNewer`): at
 * once, or `MAY_BE_NEWER_GAP_MS` after the last check such a response asked for, once for all met
 * meanwhile. Calls `onNewer` once when the deployment isn't `current`. Returns a function that
 * stops the checks.
 */
export function watchForNewVersion(current: string, onNewer: () => void): () => void {
  let lastCheck = Date.now();
  let lastAskedByAnswer = Number.NEGATIVE_INFINITY;
  /**
   * The check asked for by unreadable responses met within the gap, due at its end; null when none
   * waits.
   */
  let askingAfterGap: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearInterval(poll);
    stopListening();
    if (askingAfterGap !== null) clearTimeout(askingAfterGap);
    document.removeEventListener("visibilitychange", checkIfDue);
    window.removeEventListener("pageshow", checkIfDue);
    window.removeEventListener("online", checkIfDue);
  };
  const check = async () => {
    lastCheck = Date.now();
    const latest = await fetchAppVersion();
    if (stopped || latest === null || latest === current) return;
    stop();
    onNewer();
  };
  function checkIfDue() {
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    if (Date.now() - lastCheck >= VERSION_CHECK_MS) void check();
  }
  const poll = setInterval(checkIfDue, DUE_POLL_MS);
  const askForAnswer = () => {
    askingAfterGap = null;
    lastAskedByAnswer = Date.now();
    void check();
  };
  const stopListening = onServerMayBeNewer(() => {
    const gapLeft = lastAskedByAnswer + MAY_BE_NEWER_GAP_MS - Date.now();
    if (gapLeft <= 0) askForAnswer();
    else askingAfterGap ??= setTimeout(askForAnswer, gapLeft);
  });
  document.addEventListener("visibilitychange", checkIfDue);
  window.addEventListener("pageshow", checkIfDue);
  window.addEventListener("online", checkIfDue);
  return stop;
}

/**
 * Whether the site has been deployed again since this page loaded. `version` is the deployment
 * the page was built for; null (a build with no name) never checks.
 */
export function useNewVersion(version: string | null): boolean {
  const [outdated, setOutdated] = useState(false);
  const watching = version !== null && !outdated;
  useEffect(() => {
    if (!watching) return;
    return watchForNewVersion(version, () => setOutdated(true));
  }, [watching, version]);
  return outdated;
}
