"use client";

import { channelsAgainst } from "@copypaste/client/realtime";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { openBytes, openText, linkKeys, type SealKey } from "#/entities/clip";
import { api, ApiError, type ClipFile, type ClipMessage, type HolderLink } from "#/shared/api";
import { applyStored, docOfStored, encodeState, holdsSnapshot, rootOf } from "#/shared/crdt";
import { backoffDelay } from "#/shared/lib";
import {
  isNotLive,
  reportFailedJoin,
  watchAsReader,
  type ReaderWatch,
  type WatchStatus,
} from "#/shared/realtime";
import type { CheckOutcome } from "../session/use-clip-session";
import {
  REJOIN_MAX_MS,
  REJOIN_MS,
  statusWhileRecovering,
  useRecoveryWhileNotLive,
} from "../session/use-recovery-while-not-live";

/**
 * What a read-only link shows: the clip loading; its text, as a doc that changes as its devices
 * type, and its files, opened under the key its link reads an encrypted clip with; that the link
 * no longer works; or that the clip couldn't load or open.
 */
export type ReaderView =
  | { phase: "loading" }
  | {
      phase: "shown";
      doc: Y.Doc;
      files: ClipFile[];
      /** The key the link reads an encrypted clip under (`readKeyOf`); null: unencrypted. */
      key: SealKey | null;
      /**
       * Whether it follows the clip live: "offline" too while its last load failed, though its
       * watch hears; "unavailable" where the site has no live sync, or its host set it up wrong.
       */
      live: ReaderLive;
      /** When (ms) a watch's outcome last told `live`; 0 before any. */
      liveAt: number;
      /** When (ms, this device's clock) the server last gave the text shown. */
      loadedAt: number;
    }
  | { phase: "gone" }
  | { phase: "failed" };

/** How a reader's page follows its clip: its watch's status, or that it can have none. */
export type ReaderLive = WatchStatus | "unavailable";

/** A clip shown that isn't followed live, by what stopped it; null for any other view. */
const notLiveOf = (view: ReaderView) =>
  view.phase === "shown" && isNotLive(view.live) ? view.live : null;

/** How the channels watched stand to the clip loaded when the holder watches its own anew. */
const WATCH_AGAIN: ReadonlySet<ReturnType<typeof channelsAgainst>> = new Set(["moved", "another"]);

/** The link `secret` makes, as its holder names it to the API. */
export const readerLinkOf = (secret: string): Promise<HolderLink> =>
  linkKeys.holderLinkOf("read", secret);

/** Whether `err` says the link, as its holder may know it, leads to no clip. */
const leadsNowhere = (err: unknown) => err instanceof ApiError && err.clipGone;

/**
 * The clip the read-only link `secret` leads to, which says whether its clip is `encrypted` (a
 * clip that isn't as it says doesn't load: `readKeyOf`), followed live: loaded, then changed by
 * each update its devices type on the text it holds and each save the server announces, loaded
 * again where a save's update or snapshot shows it lacks what was saved, or anything else changed.
 * Only the newest load shows. A load naming other channels than the watch's grant
 * (`channelsAgainst`: its read links moved them) watches them in place of the ones watched.
 * While it isn't followed live it recovers as the editor does (`useRecoveryWhileNotLive`): loaded
 * again each time the tab is looked at, and, unless the site has no live sync, watched anew then
 * and after a growing wait. `retry` loads it again after a failure. `checkForChanges` loads the
 * clip shown again as the person asked, resolving "failed" when it couldn't (and for no clip
 * shown), else "changed": a reader's load can't tell the clip unchanged.
 * A holder sends nothing anywhere.
 */
export function useReaderClip(
  secret: string,
  encrypted: boolean,
): { view: ReaderView; retry: () => void; checkForChanges: () => Promise<CheckOutcome> } {
  const [view, setView] = useState<ReaderView>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  /** The clip shown's load and watch, for what recovers them; null while none is shown. */
  const shown = useRef<{ loadAgain: () => Promise<boolean>; watchAnew: () => void } | null>(null);
  /** Changes on each watch started anew, and how many failed in a row since it last ran live. */
  const [watchAttempt, setWatchAttempt] = useState(0);
  const rewatches = useRef(0);

  useEffect(() => {
    let current = true;
    let doc: Y.Doc | null = null;
    let files: ClipFile[] = [];
    /** The key the clip shown was read under, which what its devices type is sealed under too. */
    let key: SealKey | null = null;
    /** How the watch stands, and whether the last load failed: a text that may be behind. */
    let watched: ReaderLive = "connecting";
    let behind = false;
    let liveAt = 0;
    let loadedAt = 0;
    /** A watch that hears beside a load that failed follows nothing for sure: shown as offline. */
    const live = (): ReaderLive => (behind && watched === "live" ? "offline" : watched);
    let watch: ReaderWatch | null = null;
    /** How many loads began, and the number of the last one shown: an older one shows nothing. */
    let loadsBegun = 0;
    let loadShown = 0;
    const show = () => {
      if (!current || !doc) return;
      setView({ phase: "shown", doc, files, key, live: live(), liveAt, loadedAt });
    };
    const end = (next: ReaderView) => {
      if (!current) return;
      current = false;
      shown.current = null;
      watch?.close();
      doc?.destroy();
      setView(next);
    };

    /** Loads the clip, in place of the doc shown unless it grew from the same seed. */
    const load = async (link: HolderLink) => {
      const number = ++loadsBegun;
      const { clip } = await api.byLink.get(link);
      const readKey = await linkKeys.readKeyOf({ secret, encrypted }, clip);
      const opened = await openText(clip, readKey);
      if (!current || number < loadShown) return;
      loadShown = number;
      loadedAt = Date.now();
      key = readKey;
      const loaded = docOfStored(opened);
      // Grown from the same seed: merged in, so the text shown changes in place.
      if (doc && rootOf(doc) === rootOf(loaded)) {
        applyStored(doc, [encodeState(loaded)]);
        loaded.destroy();
      } else {
        doc?.destroy();
        doc = loaded;
      }
      files = clip.files;
      behind = false;
      show();
      // A watch still starting is compared once its events join, which loads again.
      if (watch && WATCH_AGAIN.has(channelsAgainst(watch.forClip, clip))) void startWatching(link);
    };
    /**
     * Loads again, resolving whether it did; a failure other than the link gone shows the text as
     * not following live until a load succeeds.
     */
    const loadAgain = (link: HolderLink) =>
      load(link).then(
        () => true,
        (err: unknown) => {
          if (leadsNowhere(err)) end({ phase: "gone" });
          else {
            behind = true;
            show();
          }
          return false;
        },
      );

    /**
     * Merges an update a device typed on the text shown (`root`, its seed), or a save brought.
     * One on another seed's text is passed over, as the editor does: the save of a replaced text is
     * announced, which loads it. One that doesn't open is passed over too.
     */
    const merge = async (update: string, root: number | null) => {
      if (!doc || (root !== null && root !== rootOf(doc))) return;
      const shown = doc;
      const bytes = await openBytes(key, "doc", update).catch(() => null);
      if (bytes) applyStored(shown, [bytes]);
    };
    /** Whether the text shown holds what a save's snapshot says was saved; false if unsure. */
    const holds = async (snapshot: string) => {
      const bytes = await openBytes(key, "snapshot", snapshot).catch(() => null);
      if (!doc || !bytes) return false;
      try {
        return holdsSnapshot(doc, Y.decodeSnapshotV2(bytes));
      } catch {
        return false;
      }
    };
    /** Takes a save: its update merged, else loaded again unless the text holds its snapshot. */
    const takeSaved = async (link: HolderLink, saved: { update?: string; snapshot?: string }) => {
      if (saved.update) return merge(saved.update, null);
      if (saved.snapshot && (await holds(saved.snapshot))) return;
      return loadAgain(link);
    };
    const heard = (link: HolderLink) => (message: ClipMessage) => {
      switch (message.event) {
        case "update":
          return void merge(message.payload.update, message.payload.root);
        case "saved":
          return void takeSaved(link, message.payload);
        case "changed":
          return void loadAgain(link);
        case "deleted":
          return end({ phase: "gone" });
        case "cursor":
        case "cursors-wanted":
        // A reader merges no entry: it reads them once a device merged them into the text.
        case "entries-changed":
          return;
      }
    };

    /** How many watches began: one a newer one replaced hears nothing and closes. */
    let watchesBegun = 0;
    /** Watches the clip's channels as they are, in place of any watch before. */
    async function startWatching(link: HolderLink) {
      const number = ++watchesBegun;
      watch?.close();
      watch = null;
      const isCurrent = () => current && number === watchesBegun;
      try {
        const started = await watchAsReader({
          grant: () => api.byLink.realtimeGrant(link),
          onMessage: (message) => {
            if (isCurrent()) heard(link)(message);
          },
          onEventsJoined: () => {
            if (isCurrent()) void loadAgain(link);
          },
          onStatus: (status) => {
            if (!isCurrent()) return;
            if (status === "live") rewatches.current = 0;
            // A watch started anew keeps saying it is off until it hears, as the editor's does.
            watched = statusWhileRecovering(live(), status);
            if (status !== "connecting") liveAt = Date.now();
            show();
          },
        });
        if (isCurrent()) watch = started;
        else started.close();
      } catch (err) {
        if (!isCurrent()) return;
        // The text stays as loaded, said not to follow live.
        watched = reportFailedJoin(err);
        liveAt = Date.now();
        show();
      }
    }

    void (async () => {
      let link: HolderLink;
      try {
        link = await readerLinkOf(secret);
        await load(link);
      } catch (err) {
        return end(leadsNowhere(err) ? { phase: "gone" } : { phase: "failed" });
      }
      if (current) {
        shown.current = {
          loadAgain: () => loadAgain(link),
          watchAnew: () => void startWatching(link),
        };
        await startWatching(link);
      }
    })();
    return () => {
      current = false;
      shown.current = null;
      watch?.close();
      doc?.destroy();
    };
  }, [secret, encrypted, attempt]);

  // A reader's load can't tell a clip unchanged: one that came is told as a change.
  const checkForChanges = async (): Promise<CheckOutcome> =>
    (await shown.current?.loadAgain()) ? "changed" : "failed";
  useRecoveryWhileNotLive(notLiveOf(view), watchAttempt, {
    catchUp: () => void checkForChanges(),
    rejoin: () => {
      rewatches.current++;
      setWatchAttempt((n) => n + 1);
      shown.current?.watchAnew();
    },
    retryDelay: () => backoffDelay(rewatches.current, { baseMs: REJOIN_MS, maxMs: REJOIN_MAX_MS }),
  });

  return {
    view,
    checkForChanges,
    retry: () => {
      setView({ phase: "loading" });
      setAttempt((n) => n + 1);
    },
  };
}
