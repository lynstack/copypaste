"use client";

import type { ComponentProps } from "react";
import { tabMay } from "#/entities/clip";
import { ClipName } from "./clip-name";
import { CLIP_HEADER, CLIP_HEADER_ACTIONS, CLIP_HEADER_BODY, CLIP_HEADER_LINE } from "./layout";
import { ExpiryChip } from "./panel/expiry-chip";
import { ShareButtons } from "./panel/share-buttons";
import { ClipNameMarks, StatusPills } from "./status-line";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * The band over the clip: its name with its status on one line and, from `lg` (`wide`), at the
 * line's end the clip's expiry once it exists (`showsExpiry`), then sharing (`sharing`). Below
 * `lg` the bottom bar holds those, and encrypted and burn after read are marks after the name.
 */
export function ClipHeader({
  slug,
  handle,
  wide,
  status,
  showsExpiry,
  sharing,
}: {
  slug: string;
  handle: ClipSessionHandle;
  wide: boolean;
  /** `StatusPills`' props, burn after read's among them. */
  status: Omit<ComponentProps<typeof StatusPills>, "compact">;
  /** Whether the clip's settings apply: its expiry shows once it exists. */
  showsExpiry: boolean;
  /** The clip's link and title to open it elsewhere by; null where the page offers no sharing. */
  sharing: { url: string; title: string } | null;
}) {
  const { session, view } = handle;
  const { clip, held } = view;
  const expiry = showsExpiry && clip;
  return (
    <header className={CLIP_HEADER}>
      <div className={CLIP_HEADER_BODY}>
        <div className={CLIP_HEADER_LINE}>
          <ClipName slug={slug} />
          {wide ? (
            <StatusPills {...status} />
          ) : (
            <>
              <ClipNameMarks encrypted={!!held} burnOn={status.burnOn} />
              {/* Whole beside a long name, which gives way first; cut short only past most of
                  the line, where several statuses show at once. */}
              <span className="ml-auto flex max-w-[65%] min-w-0 shrink-0 justify-end">
                <StatusPills {...status} compact />
              </span>
            </>
          )}
        </div>
        {wide && (expiry || sharing) && (
          <div className={CLIP_HEADER_ACTIONS}>
            {expiry && (
              <ExpiryChip
                expiresAt={expiry.expiresAt}
                keptDays={expiry.keptDays}
                canChangeLifetime={tabMay("changeLifetime", expiry, held)}
                onExtend={session.actions.extend}
                onLifetime={session.actions.setLifetime}
              />
            )}
            {expiry && sharing && <span aria-hidden className="h-6 w-px bg-border" />}
            {sharing && <ShareButtons url={sharing.url} title={sharing.title} />}
          </div>
        )}
      </div>
    </header>
  );
}
