"use client";

import { channelsAgainst } from "@copypaste/client/realtime";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import { openBytes, openText, linkKeys, type SealKey } from "#/entities/clip";
import { api, ApiError, type ClipFile, type ClipMessage, type HolderLink } from "#/shared/api";
import { applyStored, docOfStored, encodeState, holdsSnapshot, rootOf } from "#/shared/crdt";
import { watchAsReader, type ReaderWatch, type WatchStatus } from "#/shared/realtime";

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
      /** Whether it follows the clip live; "unavailable" where the site has no live sync. */
      live: WatchStatus | "unavailable";
    }
  | { phase: "gone" }
  | { phase: "failed" };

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
 * `retry` loads it again after a failure. A holder sends nothing anywhere.
 */
export function useReaderClip(
  secret: string,
  encrypted: boolean,
): { view: ReaderView; retry: () => void } {
  const [view, setView] = useState<ReaderView>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    let doc: Y.Doc | null = null;
    let files: ClipFile[] = [];
    /** The key the clip shown was read under, which what its devices type is sealed under too. */
    let key: SealKey | null = null;
    let live: WatchStatus | "unavailable" = "connecting";
    let watch: ReaderWatch | null = null;
    /** How many loads began, and the number of the last one shown: an older one shows nothing. */
    let loadsBegun = 0;
    let loadShown = 0;
    const show = () => {
      if (current && doc) setView({ phase: "shown", doc, files, key, live });
    };
    const end = (next: ReaderView) => {
      if (!current) return;
      current = false;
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
      show();
      // A watch still starting is compared once its events join, which loads again.
      if (watch && WATCH_AGAIN.has(channelsAgainst(watch.forClip, clip))) void startWatching(link);
    };
    /** Loads again; a failure other than the link gone shows the text as not following live. */
    const loadAgain = (link: HolderLink) =>
      load(link).catch((err: unknown) => {
        if (leadsNowhere(err)) return end({ phase: "gone" });
        live = "offline";
        show();
      });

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
            live = status;
            show();
          },
        });
        if (isCurrent()) watch = started;
        else started.close();
      } catch {
        if (!isCurrent()) return;
        // No live sync, or none set up: the text stays as loaded, said so.
        live = "unavailable";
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
      if (current) await startWatching(link);
    })();
    return () => {
      current = false;
      watch?.close();
      doc?.destroy();
    };
  }, [secret, encrypted, attempt]);

  return {
    view,
    retry: () => {
      setView({ phase: "loading" });
      setAttempt((n) => n + 1);
    },
  };
}
