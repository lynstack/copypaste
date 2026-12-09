"use client";

import { cva } from "@lynstack/class-recipe";
import { type ReactNode, useEffect, useId, useRef, useState, useTransition } from "react";
import { NewPassphraseAid, useNewPassphrase } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { Button, LinkIcon, LockIcon, PasswordInput, Spinner } from "#/shared/ui";
import { useBlockedReason } from "./blocked-reason";
import { useCancelOnEscape } from "./cancel-on-escape";

/** One way to encrypt, as a card: its icon and name, what it means, and its controls. */
function ChoiceBlock({
  icon,
  title,
  description,
  descriptionId,
  children,
  ...focus
}: {
  icon: ReactNode;
  title: string;
  description: string;
  descriptionId: string;
  children: ReactNode;
  onFocus?: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3" {...focus}>
      <span className="flex items-center gap-2 text-sm font-semibold">
        <span className="text-primary">{icon}</span>
        {title}
      </span>
      <p id={descriptionId} className="text-xs text-muted-foreground">
        {description}
      </p>
      {children}
    </div>
  );
}

/**
 * Turns encryption on: a passphrase typed in its card, or a secret link after a confirm in its
 * card, which hands focus back to its button when canceled. When encryption can't change, only
 * why shows; focus held in a card then goes to why (`useBlockedReason`).
 */
export function EncryptionControl({
  disabledReason,
  onEnable,
  onEnableSecretLink,
}: {
  /** When set, encryption can't be turned on right now; shown as the reason. */
  disabledReason: string | null;
  /** Each resolves whether the change was made; on failure the form stays open. */
  onEnable: (passphrase: string) => Promise<boolean>;
  onEnableSecretLink: () => Promise<boolean>;
}) {
  const m = useMessages();
  const t = m.clip.encryption;
  const [confirming, setConfirming] = useState(false);
  /**
   * Focus went to the passphrase's card: as good as an open form, for `useBlockedReason`, which
   * moves focus to why only from the body, so it needn't be unset as focus leaves.
   */
  const [typing, setTyping] = useState(false);
  const [busy, startTransition] = useTransition();
  const linkButtonRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const passphraseId = useId();
  const linkId = useId();
  const blocked = useBlockedReason(disabledReason, confirming || typing, () => {
    setConfirming(false);
    setTyping(false);
  });

  // The confirm takes the focus its button had as it opens; once it closes, the button takes it
  // back.
  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      linkButtonRef.current?.focus();
    }
  }, [confirming]);

  const cancel = () => {
    restoreFocus.current = true;
    setConfirming(false);
  };
  const cancelsConfirm = useCancelOnEscape(cancel);

  if (blocked.element) return blocked.element;
  return (
    <div className="flex flex-col gap-2">
      <ChoiceBlock
        icon={<LockIcon />}
        title={t.passphrase}
        description={t.passphraseChoice}
        descriptionId={passphraseId}
        onFocus={() => setTyping(true)}
      >
        <PassphraseForm
          purpose="new"
          submitLabel={t.encryptShort}
          describedBy={passphraseId}
          onSubmit={async (p) => {
            // Encryption on, the control leaves; its row keeps the focus (`SummaryRow`).
            await onEnable(p);
            return true;
          }}
        />
      </ChoiceBlock>
      <ChoiceBlock
        icon={<LinkIcon />}
        title={t.secretLink}
        description={t.secretLinkChoice}
        descriptionId={linkId}
      >
        {confirming ? (
          <div className="flex flex-col gap-2 text-sm" role="group" {...cancelsConfirm}>
            <p>{t.secretLinkConfirm}</p>
            <div className="flex gap-2">
              <Button
                ref={confirmRef}
                size="sm"
                busy={busy}
                onClick={() =>
                  startTransition(async () => {
                    if (await onEnableSecretLink()) setConfirming(false);
                  })
                }
              >
                {busy && <Spinner />}
                {t.secretLinkShort}
              </Button>
              <Button variant="secondary" size="sm" busy={busy} onClick={cancel}>
                {m.common.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            ref={linkButtonRef}
            variant="secondary"
            size="sm"
            className="self-start"
            aria-describedby={linkId}
            onClick={() => {
              setConfirming(true);
              blocked.clear();
            }}
          >
            {t.secretLinkShort}
          </Button>
        )}
      </ChoiceBlock>
    </div>
  );
}

/**
 * Inline beside the clip's controls, or a block of its own (a screen or a banner). A container:
 * its field and buttons share a row from 22rem of its own width, not the window's: a block's
 * 24rem on a wide screen, not the panel's column nor a phone's.
 */
export const passphraseForm = cva({
  base: "@container flex w-full flex-col gap-2",
  variants: { layout: { inline: "sm:w-auto", block: "max-w-sm text-left" } },
  defaultVariants: { layout: "block" },
});

/**
 * Which passphrase a form asks for, which a password manager fills by: a new one to encrypt
 * with, the clip's current one, or one the clip no longer uses, which it would fill wrong.
 */
type PassphrasePurpose = "new" | "current" | "earlier";

const AUTOCOMPLETE: Record<PassphrasePurpose, string> = {
  new: "new-password",
  current: "current-password",
  earlier: "off",
};

/** The ids given, as `aria-describedby` takes them; undefined when there is none. */
const describedByOf = (...ids: (string | undefined)[]) =>
  ids.filter((id) => id !== undefined).join(" ") || undefined;

/**
 * Asks for a passphrase. `onSubmit` resolving false shows "Wrong passphrase". A new one comes with
 * the advice on its length and the offer to generate one (`NewPassphraseAid`).
 */
export function PassphraseForm({
  submitLabel,
  onSubmit,
  onCancel,
  layout,
  purpose,
  takeFocus,
  describedBy,
  children,
}: {
  submitLabel: string;
  onSubmit: (passphrase: string) => Promise<boolean>;
  onCancel?: () => void;
  layout?: "inline" | "block";
  /** A new passphrase also says to share it apart from the link, under `NewPassphraseAid`. */
  purpose: PassphrasePurpose;
  /**
   * Focuses the field when the form appears: one the user just opened, or the locked clip's, whose
   * passphrase is all its screen asks for.
   */
  takeFocus?: boolean;
  /** Ids of what says why the passphrase is asked for, read with the field. */
  describedBy?: string;
  /** Options submitted with the passphrase, under the field. */
  children?: ReactNode;
}) {
  const m = useMessages();
  const t = m.clip.encryption;
  const label = purpose === "earlier" ? t.earlierPassphrase : t.passphrase;
  const [value, setValue] = useState("");
  const fresh = useNewPassphrase(value, setValue);
  const isNew = purpose === "new";
  const [busy, startTransition] = useTransition();
  const [wrong, setWrong] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelsForm = useCancelOnEscape(onCancel);

  useEffect(() => {
    if (takeFocus) inputRef.current?.focus();
  }, [takeFocus]);

  return (
    <form
      className={passphraseForm({ layout })}
      {...cancelsForm}
      onSubmit={(e) => {
        e.preventDefault();
        if (!value) return;
        setWrong(false);
        startTransition(async () => {
          if (await onSubmit(value)) return;
          setWrong(true);
          inputRef.current?.select();
        });
      }}
    >
      <div className="flex flex-col gap-2 @min-[22rem]:flex-row @min-[22rem]:items-start">
        <div className="flex flex-1 flex-col gap-2">
          <PasswordInput
            ref={inputRef}
            {...(isNew && fresh.field)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={label}
            aria-label={label}
            aria-invalid={wrong}
            aria-describedby={describedByOf(describedBy, isNew ? fresh.aid.adviceId : undefined)}
            autoComplete={AUTOCOMPLETE[purpose]}
          />
          {isNew && <NewPassphraseAid {...fresh.aid} />}
        </div>
        <div className="flex gap-2">
          <Button type="submit" className="flex-1" busy={busy} disabled={!value}>
            {busy && <Spinner />}
            {submitLabel}
          </Button>
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
              {m.common.cancel}
            </Button>
          )}
        </div>
      </div>
      {wrong && (
        <p role="alert" className="text-sm text-destructive">
          {t.wrong}
        </p>
      )}
      {children}
      {isNew && (
        <span className="text-xs text-muted-foreground">{m.clipCommon.shareSeparately}</span>
      )}
    </form>
  );
}
