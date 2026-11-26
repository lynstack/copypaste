"use client";

import { useId, useTransition, type ReactNode } from "react";
import { useMessages, useSay } from "#/shared/i18n";
import {
  AlertIcon,
  Banner,
  Button,
  CheckIcon,
  ConfirmDeleteButton,
  CopyButton,
  CopyIcon,
  Spinner,
} from "#/shared/ui";
import { PassphraseForm } from "./panel/encryption-control";
import type { SaveState } from "../model/text/autosave";
import { type Rescued, rescuedWords } from "../model/text/rescued";

/** Says why the user's last words weren't saved and lets them copy those words. */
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
    <Banner tone="danger">
      <span>{say(rescued.reason)}</span>
      <CopyButton label={m.clip.save.copyMine} value={rescuedWords(rescued)} icon={<CopyIcon />} />
      <Button variant="ghost" size="xs" onClick={onDismiss}>
        {m.common.dismiss}
      </Button>
    </Banner>
  );
}

/**
 * Says that words an earlier load kept are sealed under a passphrase the clip no longer uses, and
 * asks for it; or discards them, once confirmed.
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
    <Banner tone="danger" labelledBy={id}>
      <span id={id}>{t.body}</span>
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
    </Banner>
  );
}

/**
 * Says to screen readers that `LockedDraftBanner` showed, which as a region it doesn't: rendered
 * once for the page, whichever screen holds the banner, so it is there before it speaks.
 */
export function LockedDraftStatus({ shown }: { shown: boolean }) {
  const t = useMessages().clip.lockedDraft;
  return (
    <span role="status" className="sr-only">
      {shown ? t.body : ""}
    </span>
  );
}

/** What the save indicator shows: the save's state, or that the text is too large to send. */
type SaveShown = SaveState | "tooLarge";

/**
 * Save status. The live region announces only outcomes, so screen readers aren't interrupted on
 * every keystroke.
 */
export function SaveIndicator({
  state,
  tooLarge,
  onRetry,
}: {
  state: SaveState;
  /** The text is over the clip's limit, so it isn't sent. */
  tooLarge: boolean;
  onRetry: () => void;
}) {
  const t = useMessages().clip.save;
  const shown: SaveShown = tooLarge ? "tooLarge" : state;
  const muted = (icon: ReactNode, words: string) => (
    <span aria-hidden className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {icon}
      {words}
    </span>
  );
  const indicators: Record<SaveShown, { announced: string; drawn: ReactNode }> = {
    idle: { announced: "", drawn: null },
    pending: { announced: "", drawn: muted(null, t.editing) },
    saving: { announced: "", drawn: muted(<Spinner />, t.saving) },
    saved: { announced: t.saved, drawn: muted(<CheckIcon />, t.saved) },
    error: {
      announced: t.notSaved,
      drawn: (
        <Button variant="destructive-ghost" size="xs" onClick={onRetry}>
          <AlertIcon />
          {t.notSavedRetry}
        </Button>
      ),
    },
    tooLarge: {
      announced: t.notSavedTooLarge,
      drawn: (
        <span aria-hidden className="inline-flex items-center gap-1.5 text-xs text-destructive">
          <AlertIcon />
          {t.notSaved}
        </span>
      ),
    },
  };
  return (
    <>
      <span role="status" className="sr-only">
        {indicators[shown].announced}
      </span>
      {indicators[shown].drawn}
    </>
  );
}

/** "Reveal clip" button, showing a spinner while `onReveal` runs. */
export function RevealButton({ onReveal }: { onReveal: () => Promise<unknown> }) {
  const m = useMessages();
  const [busy, startTransition] = useTransition();
  return (
    <Button
      disabled={busy}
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
