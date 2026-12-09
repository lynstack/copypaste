"use client";

import { replaceUnstorableText } from "@copypaste/core/text-size";
import { useRef } from "react";
import {
  CLIP_LINK_PAGE,
  clipAddressPath,
  createUnderFreeName,
  generateMemorableSlug,
  handOffFiles,
  newClipRequest,
  type NewClipAttempt,
} from "#/entities/clip";
import { primeClip } from "#/shared/api";
import { pagePath } from "#/shared/config";
import { type HeldKey, newLinkSecret, tabKeys } from "#/shared/crypto";
import { useRouter } from "#/shared/navigation";

/**
 * What the form creates a clip from; `secretLink`: encrypted with a secret link's key in place of
 * `passphrase`; `lifetime` is minutes, null to keep it while in use, or undefined for the site's
 * default.
 */
type CreateInputs = {
  text: string;
  passphrase: string;
  secretLink: boolean;
  burn: boolean;
  lifetime: number | null | undefined;
};

/**
 * A create, with the key its text was encrypted under (null: unencrypted) and its link's secret
 * (null: none), which the clip's link carries.
 */
type NewCreate = { attempt: NewClipAttempt; key: HeldKey | null; linkSecret: string | null };

/**
 * Creates a clip under a generated name, encrypted in the browser if given a passphrase, and
 * opens it. A create whose response was lost is retried unchanged (`createUnderFreeName`), so it
 * can't make two clips.
 */
export function useCreateClip() {
  const router = useRouter();
  const nextSlug = useRef<string | null>(null);

  /**
   * Picks the clip name early and prefetches the clip page, so navigation after saving is
   * instant: one page for every clip, whose request never names one.
   */
  function warmUp() {
    if (nextSlug.current) return;
    nextSlug.current = generateMemorableSlug();
    router.prefetch(pagePath(CLIP_LINK_PAGE));
  }

  /**
   * The create of a clip of `inputs` (`newClipRequest`), under the name picked for it; a
   * character no clip can store goes as U+FFFD (`replaceUnstorableText`).
   */
  async function newCreate(inputs: CreateInputs): Promise<NewCreate> {
    const linkSecret = inputs.secretLink ? newLinkSecret() : null;
    const { bodyFor, key } = await newClipRequest({
      text: replaceUnstorableText(inputs.text),
      passphrase: inputs.passphrase,
      linkSecret,
      burnAfterRead: inputs.burn,
      ttlMinutes: inputs.lifetime,
    });
    // Each create takes a name of its own.
    const slug = nextSlug.current ?? generateMemorableSlug();
    nextSlug.current = null;
    return { key, linkSecret, attempt: { slug, bodyFor } };
  }

  /**
   * Creates the clip and opens it with `attachments` to upload; throws when it can't. `retrying`
   * is told while the create waits to be retried.
   */
  async function create(
    inputs: CreateInputs,
    attachments: File[],
    retrying?: (waiting: boolean) => void,
  ) {
    const sending = await newCreate(inputs);
    const requestedAt = Date.now();
    const { slug, saved: res } = await createUnderFreeName(sending.attempt, { retrying });
    // Hand the saved clip (and key) to the clip page so it renders without refetching.
    if (res.created) primeClip(slug, { clip: res.clip }, requestedAt);
    // The tab opens it under the key made for it, its slots those of the name it took.
    const { key } = sending;
    if (key) tabKeys().hold(slug, { ...key, createdAt: res.clip.createdAt, keptAt: Date.now() });
    handOffFiles(slug, attachments);
    // A secret link's clip opens only at its full link, which only its fragment carries.
    router.push(pagePath(clipAddressPath(slug, sending.linkSecret)));
  }

  return { warmUp, create };
}
