"use client";

import type { SiteLimits } from "@copypaste/core/limits";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { textOverLimit } from "#/entities/clip";
import type { Message } from "#/shared/i18n";
import { shareText, type WaitingShare } from "#/shared/share-target";
import type { useAttachments } from "./use-attachments";
import { useWaitingShares } from "./use-waiting-shares";

/** Why the share `id` couldn't go in the form whole. */
export type RefusedShare = { id: string; words: Message };

/**
 * What other apps shared, taken into the new clip's form (`useWaitingShares`). Once the shares and
 * the site's limits are known, a form still empty with exactly one share waiting gets it at once:
 * `filled` until the person changes what it put there (`keepFilled`) or takes it out
 * (`discardFilled`). Any other share waits to be added (`add`) or discarded. Focus moves to the
 * next share's first button, else to `submitRef`, as the one acted on goes.
 */
export function useShareIntake({
  text,
  setText,
  attachments,
  limits,
  offersFiles,
  busy,
  warmUp,
  submitRef,
}: {
  text: string;
  setText: (text: string) => void;
  attachments: ReturnType<typeof useAttachments>;
  limits: SiteLimits | null;
  offersFiles: boolean;
  busy: boolean;
  warmUp: () => void;
  submitRef: RefObject<HTMLButtonElement | null>;
}) {
  const shared = useWaitingShares();
  const listRef = useRef<HTMLUListElement>(null);
  /** Index of the share whose first button takes the focus next, once the one acted on is gone. */
  const focusShareAt = useRef<number | null>(null);
  const [added, setAdded] = useState(0);
  const [refused, setRefused] = useState<RefusedShare | null>(null);
  /** The share the form was filled with as the page opened, while the form holds it unchanged. */
  const [filled, setFilled] = useState<string | null>(null);
  const filledOnce = useRef(false);

  // The share acted on took its focused button with it: the next share's takes it, else Create.
  useLayoutEffect(() => {
    const at = focusShareAt.current;
    if (at === null) return;
    focusShareAt.current = null;
    const items = listRef.current?.querySelectorAll("li") ?? [];
    const next = items[Math.min(at, items.length - 1)]?.querySelector("button");
    (next ?? submitRef.current)?.focus();
  }, [shared.shares, submitRef]);

  /**
   * Puts the whole of `share` in the form, or none of it, saying why on its card: its text after
   * the text there, or attached as a file when the two would be over the site's limit and the site
   * takes files; its files attached. Whether it went in.
   */
  function add(share: WaitingShare): boolean {
    if (busy || !limits) return false;
    setRefused(null);
    const sharedText = shareText(share);
    const joined = text === "" ? sharedText : `${text}\n${sharedText}`;
    const textAsFile = sharedText !== "" && textOverLimit(joined, limits) !== null && offersFiles;
    if (share.files.length > 0 || textAsFile) {
      const pasted = textAsFile ? { text: sharedText, maxTextBytes: limits.maxTextBytes } : null;
      const words = attachments.attachWhole(share.files, pasted);
      if (words) {
        setRefused({ id: share.id, words });
        return false;
      }
    }
    if (sharedText !== "" && !textAsFile) {
      setText(joined);
      warmUp();
    }
    focusShareAt.current = shared.shares.indexOf(share);
    shared.markAdded(share.id);
    setAdded((n) => n + 1);
    return true;
  }

  // Once: a form the person already typed in, or more than one share, waits for them to choose.
  const fillOnOpen = useEffectEvent(() => {
    if (filledOnce.current) return;
    filledOnce.current = true;
    const [only, ...more] = shared.shares;
    const empty = text === "" && attachments.files.length === 0;
    if (only && more.length === 0 && empty && add(only)) setFilled(only.id);
  });
  const ready = shared.loaded && limits !== null;
  useEffect(() => {
    if (ready) fillOnOpen();
  }, [ready]);

  return {
    shares: shared.shares,
    error: shared.error,
    dismissError: shared.dismissError,
    refused,
    listRef,
    /** Counts the shares put in the form, for saying so once each. */
    added,
    filled: filled !== null,
    add,
    discard(share: WaitingShare) {
      focusShareAt.current = shared.shares.indexOf(share);
      setRefused(null);
      shared.discard(share.id);
    },
    /** Empties the form of the share it was filled with, which was all it held, and deletes it. */
    discardFilled() {
      if (filled === null) return;
      setText("");
      attachments.clear();
      shared.discard(filled);
      setFilled(null);
      submitRef.current?.focus();
    },
    /** The person changed what the form was filled with: it is theirs now, kept as any text. */
    keepFilled: () => setFilled(null),
    /** The clip was created from the form: the shares in it are deleted. */
    created() {
      setFilled(null);
      shared.created();
    },
  };
}
