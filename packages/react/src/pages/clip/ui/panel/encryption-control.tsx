"use client";

import { cva } from "@lynstack/class-recipe";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, LinkIcon, LockIcon, PasswordInput, Spinner } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";

/** What the control has open: the passphrase's form, or the secret link's or removal's confirm. */
type Opened = "passphrase" | "secretLink" | "remove";

/**
 * Turns encryption on, under a passphrase or as a secret link, or off, after a form or
 * confirmation; refocuses the button that opened it.
 */
export function EncryptionControl({
  encrypted,
  disabledReason,
  onEnable,
  onEnableSecretLink,
  onDisable,
}: {
  encrypted: boolean;
  /** When set, encryption can't be changed right now; shown as the reason. */
  disabledReason: string | null;
  /** Each resolves whether the change was made; on failure the form stays open. */
  onEnable: (passphrase: string) => Promise<boolean>;
  onEnableSecretLink: () => Promise<boolean>;
  onDisable: () => Promise<boolean>;
}) {
  const m = useMessages();
  const t = m.clip.encryption;
  const [opened, setOpened] = useState<Opened | null>(null);
  const open = opened !== null;
  const [busy, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const secretLinkRef = useRef<HTMLButtonElement>(null);
  // What was opened last, whose button takes focus back when it closes; null: the first one's.
  const lastOpened = useRef<Opened | null>(null);
  const restoreFocus = useRef(false);
  const [shownReason, setShownReason] = useState(disabledReason);
  /** The form closed because encryption stopped being changeable: focus goes to why. */
  const [reasonTakesFocus, setReasonTakesFocus] = useState(false);
  // Closed for good, not hidden: reopened later, the form would take focus from wherever it is.
  if (disabledReason !== shownReason) {
    setShownReason(disabledReason);
    if (disabledReason && open) {
      setOpened(null);
      setReasonTakesFocus(true);
    }
  }

  // After the form or confirmation closes, put focus back on the button that opened it.
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      const opener = lastOpened.current === "secretLink" ? secretLinkRef : triggerRef;
      opener.current?.focus();
    }
  }, [open, encrypted]);

  const close = () => {
    restoreFocus.current = true;
    setOpened(null);
  };
  const cancelsConfirm = useCancelOnEscape(close);

  if (disabledReason) {
    return (
      <span
        tabIndex={-1}
        ref={(element) => {
          // Only focus the form took with it, never focus the user has elsewhere.
          if (!element || !reasonTakesFocus) return;
          if (document.activeElement === document.body) element.focus();
          setReasonTakesFocus(false);
        }}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground outline-none"
      >
        <LockIcon />
        {disabledReason}
      </span>
    );
  }
  const openAs = (what: Opened) => {
    lastOpened.current = what;
    setOpened(what);
    setReasonTakesFocus(false);
  };
  if (!open) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button
          ref={triggerRef}
          variant="outline"
          onClick={() => openAs(encrypted ? "remove" : "passphrase")}
        >
          <LockIcon />
          {encrypted ? t.remove : t.encrypt}
        </Button>
        {!encrypted && (
          <Button ref={secretLinkRef} variant="outline" onClick={() => openAs("secretLink")}>
            <LinkIcon />
            {t.secretLink}
          </Button>
        )}
      </div>
    );
  }
  if (opened === "secretLink") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" {...cancelsConfirm}>
        <span>{t.secretLinkConfirm}</span>
        <Button
          disabled={busy}
          onClick={() =>
            startTransition(async () => {
              if (!(await onEnableSecretLink())) return;
              // Its button leaves with encryption on: the one that stays takes focus.
              lastOpened.current = null;
              close();
            })
          }
        >
          {busy && <Spinner />}
          {t.secretLinkShort}
        </Button>
        <Button variant="outline" disabled={busy} onClick={close}>
          {m.common.cancel}
        </Button>
      </div>
    );
  }
  if (opened === "remove") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" {...cancelsConfirm}>
        <span>{t.removeConfirm}</span>
        <Button
          variant="destructive-outline"
          disabled={busy}
          onClick={() =>
            startTransition(async () => {
              if (await onDisable()) close();
            })
          }
        >
          {busy && <Spinner />}
          {t.removeShort}
        </Button>
        <Button variant="outline" disabled={busy} onClick={close}>
          {m.common.cancel}
        </Button>
      </div>
    );
  }
  return (
    <PassphraseForm
      layout="inline"
      purpose="new"
      takeFocus
      submitLabel={t.encryptShort}
      onCancel={close}
      onSubmit={async (p) => {
        if (await onEnable(p)) close();
        return true;
      }}
    />
  );
}

/** Inline beside the clip's controls, or a block of its own (a screen or a banner). */
export const passphraseForm = cva({
  base: "flex w-full flex-col gap-2",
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

/** Asks for a passphrase. `onSubmit` resolving false shows "Wrong passphrase". */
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
  /** A new passphrase also says to share it apart from the link. */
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
      <div className="flex flex-col gap-2 sm:flex-row">
        <PasswordInput
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={label}
          aria-label={label}
          aria-invalid={wrong}
          aria-describedby={describedBy}
          autoComplete={AUTOCOMPLETE[purpose]}
          className="flex-1"
        />
        <div className="flex gap-2">
          <Button type="submit" className="flex-1" disabled={busy || !value}>
            {busy && <Spinner />}
            {submitLabel}
          </Button>
          {onCancel && (
            <Button variant="outline" onClick={onCancel}>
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
      {purpose === "new" && (
        <span className="text-xs text-muted-foreground">{m.clipCommon.shareSeparately}</span>
      )}
    </form>
  );
}
