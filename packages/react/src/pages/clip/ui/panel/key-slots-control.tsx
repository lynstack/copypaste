"use client";

import { LinkIcon } from "@lynstack/gom-react/icons/link";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, Spinner } from "#/shared/ui";
import { useCancelOnEscape } from "./cancel-on-escape";
import { PassphraseForm } from "./encryption-control";
import { draftKey, usePanelDraft, usePanelWork } from "./panel-drafts";
import { PANEL_ROW } from "./panel-rows";

/** What the control has open: a form or a confirm of one change to how the clip opens. */
type Opened = "setPassphrase" | "changePassphrase" | "removePassphrase" | "addLink" | "revokeLink";

/** The way to open the clip each change is about: its form opens under that way's line. */
const SLOT_OF: Record<Opened, "passphrase" | "link"> = {
  setPassphrase: "passphrase",
  changePassphrase: "passphrase",
  removePassphrase: "passphrase",
  addLink: "link",
  revokeLink: "link",
};

/**
 * The ways an encrypted clip opens, its passphrase and its secret link, each to set, change or
 * remove, its creator's: a removal or a change says first what stops opening the clip, a link
 * shared before too when the passphrase changes or goes. The page keeps one way of each kind, and
 * always one way at least.
 */
export function KeySlotsControl({
  hasPassphrase,
  hasLink,
  keepsPassphrase,
  onSetPassphrase,
  onChangePassphrase,
  onRemovePassphrase,
  onAddLink,
  onRevokeLink,
}: {
  hasPassphrase: boolean;
  hasLink: boolean;
  /** Whether revoking the link keeps the passphrase unasked: this tab opened the clip by it. */
  keepsPassphrase: boolean;
  /** Each resolves whether the change was made; on failure the form stays open. */
  onSetPassphrase: (passphrase: string) => Promise<boolean>;
  onChangePassphrase: (passphrase: string) => Promise<boolean>;
  onRemovePassphrase: () => Promise<boolean>;
  onAddLink: () => Promise<boolean>;
  /** Resolves "wrong" for a passphrase given that doesn't open the clip. */
  onRevokeLink: (passphrase: string | null) => Promise<boolean | "wrong">;
}) {
  const m = useMessages();
  const t = m.clip.encryption;
  const [opened, setOpened] = usePanelDraft<Opened | null>(
    draftKey(PANEL_ROW.encryption, "slots.opened"),
    null,
  );
  const [busy, send] = usePanelWork(draftKey(PANEL_ROW.encryption, "slots.busy"));
  const boxId = useId();
  const close = () => {
    const from = opened;
    setOpened(null);
    // Focus goes back to the button it opened from, shown again with its line, never lost to
    // the page.
    requestAnimationFrame(() =>
      document.getElementById(boxId)?.querySelector<HTMLElement>(`[data-opens="${from}"]`)?.focus(),
    );
  };
  const cancels = useCancelOnEscape(close);
  // A confirm takes focus as it opens, so Escape and the keyboard reach it (a form takes its own).
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (opened !== null) confirmRef.current?.focus();
  }, [opened]);
  /** Runs `change`, closing once it was made. */
  const run = (change: () => Promise<boolean>) =>
    send(async () => {
      if (await change()) close();
    });

  /** Asks first, `label` doing `change`: in the destructive color when it stops a way opening. */
  const confirm = (
    words: string,
    label: string,
    change: () => Promise<boolean>,
    stopsOpening = true,
  ) => (
    <div className="flex flex-col gap-2 text-sm" role="group" {...cancels}>
      <p>{words}</p>
      <div className="flex gap-2">
        <Button
          ref={confirmRef}
          variant={stopsOpening ? "destructive" : "default"}
          size="sm"
          busy={busy}
          onClick={() => run(change)}
        >
          {busy && <Spinner />}
          {label}
        </Button>
        <Button variant="secondary" size="sm" busy={busy} onClick={close}>
          {m.common.cancel}
        </Button>
      </div>
    </div>
  );

  /** The form or confirm of `what`, open under the way it changes. */
  const formOf = (what: Opened): ReactNode => {
    switch (what) {
      case "setPassphrase":
      case "changePassphrase": {
        const changing = what === "changePassphrase";
        return (
          <PassphraseForm
            purpose="new"
            draft={draftKey(PANEL_ROW.encryption, `slots.${what}.passphrase`)}
            takeFocus
            submitLabel={changing ? t.changePassphrase : t.setPassphrase}
            onCancel={close}
            onSubmit={async (p) => {
              if (await (changing ? onChangePassphrase(p) : onSetPassphrase(p))) close();
              return true;
            }}
          >
            {changing && (
              <span className="text-xs text-muted-foreground">
                {hasLink ? t.changePassphraseHintWithLink : t.changePassphraseHint}
              </span>
            )}
          </PassphraseForm>
        );
      }
      case "removePassphrase":
        return confirm(t.removePassphraseConfirm, t.removePassphrase, onRemovePassphrase);
      case "addLink":
        return confirm(t.addSecretLinkConfirm, t.addSecretLink, onAddLink, false);
      case "revokeLink":
        if (keepsPassphrase) {
          return confirm(t.revokeSecretLinkConfirm, t.revokeSecretLink, async () => {
            return (await onRevokeLink(null)) === true;
          });
        }
        return (
          <PassphraseForm
            purpose="current"
            draft={draftKey(PANEL_ROW.encryption, `slots.${what}.passphrase`)}
            takeFocus
            submitLabel={t.revokeSecretLink}
            onCancel={close}
            onSubmit={async (p) => {
              const done = await onRevokeLink(p);
              if (done === "wrong") return false;
              if (done) close();
              return true;
            }}
          >
            <span className="text-xs text-muted-foreground">
              {t.revokeSecretLinkConfirm} {t.revokeNeedsPassphrase}
            </span>
          </PassphraseForm>
        );
    }
  };
  const openUnder = opened === null ? null : SLOT_OF[opened];
  const underPassphrase = openUnder === "passphrase";
  const underLink = openUnder === "link";
  /** What is open under `slot`'s line; nothing while that line has nothing open. */
  const formUnder = (slot: "passphrase" | "link") =>
    opened !== null && SLOT_OF[opened] === slot ? formOf(opened) : null;
  const actionButton = (what: Opened, label: string, danger = false) => (
    <Button
      variant={danger ? "destructive-ghost" : "secondary"}
      size="xs"
      data-opens={what}
      onClick={() => setOpened(what)}
    >
      {label}
    </Button>
  );

  return (
    <div id={boxId} className="flex flex-col gap-2" role="group" aria-label={t.opensWith}>
      <p className="text-xs font-semibold text-muted-foreground">{t.opensWith}</p>
      <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
        <div className="flex flex-col gap-2.5 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-primary">
              <LockIcon />
            </span>
            <span className="mr-auto font-medium">{t.passphrase}</span>
            {underPassphrase ? null : hasPassphrase ? (
              // Wrapped as one, below the name where the column is narrow, never apart.
              <div className="ml-auto flex gap-1">
                {actionButton("changePassphrase", t.changePassphrase)}
                {/* The clip keeps one way to open at least. */}
                {hasLink && actionButton("removePassphrase", t.removePassphrase, true)}
              </div>
            ) : (
              actionButton("setPassphrase", t.setPassphrase)
            )}
          </div>
          {formUnder("passphrase")}
        </div>
        <div className="flex flex-col gap-2.5 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-primary">
              <LinkIcon />
            </span>
            <span className="mr-auto font-medium">{t.secretLink}</span>
            {underLink
              ? null
              : hasLink
                ? hasPassphrase && actionButton("revokeLink", t.revokeSecretLink, true)
                : actionButton("addLink", t.addSecretLink)}
          </div>
          {formUnder("link")}
        </div>
      </div>
    </div>
  );
}
