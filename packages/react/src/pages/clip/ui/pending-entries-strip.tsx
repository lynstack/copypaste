"use client";

import { useMessages } from "#/shared/i18n";
import {
  Banner,
  Button,
  ConfirmDeleteButton,
  CopyButton,
  CopyIcon,
  InboxIcon,
  useAnnouncement,
} from "#/shared/ui";
import { asParagraph } from "../lib/entry-paragraph";
import type { ClipSessionHandle } from "../model/session/use-clip-session";
import { useEntryMerging } from "../model/text/use-pending-entries";

/** `texts` as one text to copy: each a paragraph of its own, as a merge joins them. */
const joined = (texts: readonly string[]) =>
  texts.reduce((all, text) => all + asParagraph(all, text), "");

/**
 * A strip under the clip's header while entries sent into it wait unmerged: their text doesn't
 * fit the clip beside its own, or they couldn't be read or merged. It says how many wait and
 * offers their text to copy, to try again, and to drop them, asked twice. Entries on their way
 * into the text show nothing here: they show in the text once merged.
 */
export function PendingEntriesStrip({ handle }: { handle: ClipSessionHandle }) {
  const t = useMessages().links.entries;
  const pending = useEntryMerging(handle);
  const waiting = pending !== null && pending.status !== "merging" ? pending : null;
  const count = waiting?.taken.count ?? 0;
  const words = waiting === null ? "" : t[waiting.status === "full" ? "full" : "failed"](count);
  useAnnouncement(words);
  const { entries } = handle.session;
  return (
    <Banner
      tone="warning"
      layout="strip"
      open={waiting !== null}
      icon={<InboxIcon />}
      actions={
        waiting && (
          <>
            {waiting.texts.length > 0 && (
              <CopyButton
                label={t.copy}
                value={joined(waiting.texts)}
                icon={<CopyIcon />}
                variant="warning"
                size="chip"
                shape="pill"
              />
            )}
            <Button
              variant="warning"
              size="chip"
              shape="pill"
              onClick={() => void entries.readAndMerge()}
            >
              {t.retry}
            </Button>
            <ConfirmDeleteButton
              label={t.discard}
              confirmLabel={t.discardConfirm(count)}
              size="xs"
              look="ghost"
              onConfirm={() => entries.discard()}
            />
          </>
        )
      }
    >
      {words}
    </Banner>
  );
}
