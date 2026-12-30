"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { useId, useTransition, type ReactNode } from "react";
import { useMessages, useSay } from "#/shared/i18n";
import {
  Banner,
  Button,
  ConfirmDeleteButton,
  CopyButton,
  Spinner,
  useAnnouncement,
} from "#/shared/ui";
import { PassphraseForm } from "./panel/encryption-control";
import type { SaveState } from "../model/text/autosave";
import { type Rescued, rescuedWords } from "../model/text/rescued";

/**
 * Says why the rescued text couldn't be saved (`rescued.reason`) and lets the user copy it;
 * nothing when `rescued` is null.
 */
export function RescueBanner({
  rescued,
  onDismiss,
}: {
  rescued: Rescued | null;
  onDismiss: () => void;
}) {
  const m = useMessages();
  const say = useSay();
  if (!rescued) return null;
  return (
    <Banner
      tone="danger"
      icon={<AlertIcon />}
      reads={say(rescued.reason)}
      actions={
        <CopyButton
          label={m.clip.save.copyMine}
          value={rescuedWords(rescued)}
          icon={CopyIcon}
          variant="secondary"
          size="sm"
        />
      }
      dismiss={{ label: m.common.dismiss, onDismiss }}
    >
      {say(rescued.reason)}
    </Banner>
  );
}

/**
 * Says that text an earlier load kept is sealed under a passphrase the clip no longer uses, and
 * asks for that passphrase; or discards the text, once confirmed.
 */
export function LockedDraftBanner({
  shown,
  onUnlock,
  onDiscard,
}: {
  shown: boolean;
  /** Resolves false when the passphrase opens none of them. */
  onUnlock: (passphrase: string) => Promise<boolean>;
  onDiscard: () => void;
}) {
  const t = useMessages().clip.lockedDraft;
  const id = useId();
  if (!shown) return null;
  return (
    <Banner
      tone="danger"
      icon={<LockIcon />}
      labelledBy={id}
      actions={
        <>
          <PassphraseForm
            submitLabel={t.unlock}
            onSubmit={onUnlock}
            purpose="earlier"
            describedBy={id}
          />
          <ConfirmDeleteButton
            size="sm"
            label={t.discard}
            confirmLabel={t.confirmDiscard}
            onConfirm={onDiscard}
            describedBy={id}
          />
        </>
      }
    >
      <span id={id}>{t.body}</span>
    </Banner>
  );
}

/**
 * Says to screen readers that `LockedDraftBanner` showed, which as a region it doesn't: rendered
 * once for the page, whichever screen holds the banner, so it reads the banner's coming alone.
 */
export function LockedDraftStatus({ shown }: { shown: boolean }) {
  const t = useMessages().clip.lockedDraft;
  useAnnouncement(shown ? t.body : "");
  return null;
}

/** What the save indicator shows: the save's state, or that the text is too large to send. */
type SaveShown = SaveState | "tooLarge";

/**
 * Save status, and before the first save of a clip not created yet, that it isn't saved: in the
 * text's footer, so the first save changes words in place and moves nothing. Only outcomes are
 * read (`useAnnouncement`), so screen readers aren't interrupted on every keystroke.
 */
export function SaveIndicator({
  state,
  notCreated,
  tooLarge,
  onRetry,
}: {
  state: SaveState;
  /** No clip exists under the name yet: typing creates it. */
  notCreated: boolean;
  /** The text is over the clip's limit, so it isn't sent. */
  tooLarge: boolean;
  onRetry: () => void;
}) {
  const m = useMessages();
  const t = m.clip.save;
  const shown: SaveShown = tooLarge ? "tooLarge" : state;
  const muted = (icon: ReactNode, words: string) => (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {icon}
      {words}
    </span>
  );
  // Retry sends it again now, and a text refused again says why again.
  const notSaved = {
    announced: t.notSaved,
    drawn: (
      <Button variant="destructive-ghost" size="xs" onClick={onRetry}>
        <AlertIcon className="size-3.5" />
        {t.notSavedRetry}
      </Button>
    ),
  };
  const indicators: Record<SaveShown, { announced: string; drawn: ReactNode }> = {
    idle: { announced: "", drawn: notCreated ? muted(null, m.clip.editor.notSavedYet) : null },
    pending: { announced: "", drawn: muted(null, t.editing) },
    saving: { announced: "", drawn: muted(<Spinner size="sm" />, t.saving) },
    saved: { announced: t.saved, drawn: muted(<CheckIcon className="size-3.5" />, t.saved) },
    error: notSaved,
    held: notSaved,
    tooLarge: {
      announced: t.notSavedTooLarge,
      drawn: (
        <span className="inline-flex items-center gap-1.5 text-xs text-destructive">
          <AlertIcon className="size-3.5" />
          {t.notSaved}
        </span>
      ),
    },
  };
  useAnnouncement(indicators[shown].announced);
  return indicators[shown].drawn;
}

/** "Reveal clip" button, showing a spinner while `onReveal` runs. */
export function RevealButton({ onReveal }: { onReveal: () => Promise<unknown> }) {
  const m = useMessages();
  const [busy, startTransition] = useTransition();
  return (
    <Button
      busy={busy}
      onClick={() =>
        startTransition(async () => {
          await onReveal();
        })
      }
    >
      {busy && <Spinner />}
      {m.clip.sealed.reveal}
    </Button>
  );
}
