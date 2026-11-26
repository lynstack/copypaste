"use client";

import { useId, useState, type ReactNode } from "react";
import { pagePath } from "#/shared/config";
import { useMessages, useSay, type Message } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import {
  AlertIcon,
  Button,
  buttonVariants,
  FlameIcon,
  LockIcon,
  StatusScreen,
  UnlinkIcon,
} from "#/shared/ui";
import { RevealButton } from "./controls";
import { PassphraseForm } from "./panel/encryption-control";
import { RememberKeyToggle } from "./panel/remember-key-toggle";

// Full-screen states of the clip page, shown instead of the editor.

/** The clip couldn't be loaded; offers a page reload. */
export function LoadErrorScreen({ message, children }: { message: Message; children?: ReactNode }) {
  const m = useMessages();
  const say = useSay();
  return (
    <StatusScreen
      icon={<AlertIcon />}
      tone="destructive"
      title={m.clip.screens.loadFailed}
      description={say(message)}
      actions={
        <Button variant="outline" onClick={() => window.location.reload()}>
          {m.common.tryAgain}
        </Button>
      }
    >
      {children}
    </StatusScreen>
  );
}

/** Shown in place of a deleted clip; `reason` is the heading. */
export function GoneScreen({ reason, children }: { reason: Message; children?: ReactNode }) {
  const m = useMessages();
  const say = useSay();
  return (
    <StatusScreen
      icon={<UnlinkIcon />}
      title={say(reason)}
      actions={
        <Link href={pagePath("/")} className={buttonVariants()}>
          {m.clip.screens.createNew}
        </Link>
      }
    >
      {children}
    </StatusScreen>
  );
}

/**
 * A burn-after-read clip waiting to be revealed (which deletes it). `askPassphrase`: an
 * encrypted one whose key this tab doesn't hold says it needs its passphrase and asks for it
 * first, tried before the reveal (`onRevealWithPassphrase`, false when it's wrong), so a wrong one
 * deletes nothing.
 */
export function SealedScreen({
  askPassphrase,
  onReveal,
  onRevealWithPassphrase,
  children,
}: {
  askPassphrase: boolean;
  onReveal: () => Promise<unknown>;
  onRevealWithPassphrase: (passphrase: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const t = useMessages().clip.sealed;
  const id = useId();
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  return (
    <StatusScreen
      icon={<FlameIcon />}
      tone="primary"
      title={t.title}
      titleId={titleId}
      description={`${t.body}${askPassphrase ? ` ${t.needPassphrase}` : ""}`}
      descriptionId={descriptionId}
      actions={
        askPassphrase ? (
          <PassphraseForm
            submitLabel={t.reveal}
            purpose="current"
            onSubmit={onRevealWithPassphrase}
            describedBy={`${titleId} ${descriptionId}`}
          />
        ) : (
          <RevealButton onReveal={onReveal} />
        )
      }
    >
      {children}
    </StatusScreen>
  );
}

/**
 * An encrypted clip waiting for its passphrase. `focusPassphrase`: the field takes focus, read
 * with the screen's title and description; otherwise the title does, as on every screen.
 */
export function LockedScreen({
  burned,
  canRemember,
  focusPassphrase,
  onUnlock,
  children,
}: {
  burned: boolean;
  /** Offers to keep the key on this device: not for a clip deleted already, which it can't open. */
  canRemember: boolean;
  focusPassphrase: boolean;
  /** `remember`: keep the key on this device too. */
  onUnlock: (passphrase: string, remember: boolean) => Promise<boolean>;
  children?: ReactNode;
}) {
  const t = useMessages().clip.locked;
  const id = useId();
  const [remember, setRemember] = useState(false);
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  return (
    <StatusScreen
      icon={<LockIcon />}
      tone="primary"
      title={t.title}
      titleId={titleId}
      description={`${t.body}${burned ? ` ${t.burnedKeepOpen}` : ""}`}
      descriptionId={descriptionId}
      focusTitle={!focusPassphrase}
      actions={
        <PassphraseForm
          submitLabel={t.unlock}
          purpose="current"
          onSubmit={(passphrase) => onUnlock(passphrase, remember)}
          takeFocus={focusPassphrase}
          describedBy={`${titleId} ${descriptionId}`}
        >
          {canRemember && <RememberKeyToggle on={remember} onChange={setRemember} />}
        </PassphraseForm>
      }
    >
      {children}
    </StatusScreen>
  );
}

/**
 * A clip under a secret link's key, which only its full link opens: the link shown carries none
 * (`wrong` false), or one that doesn't open it.
 */
export function LinkKeyScreen({ wrong, children }: { wrong: boolean; children?: ReactNode }) {
  const m = useMessages();
  const t = wrong ? m.clip.linkKey.wrong : m.clip.linkKey.missing;
  return (
    <StatusScreen
      icon={<LockIcon />}
      tone="primary"
      title={t.title}
      description={t.body}
      actions={
        <Link href={pagePath("/")} className={buttonVariants({ variant: "outline" })}>
          {m.clip.screens.createNew}
        </Link>
      }
    >
      {children}
    </StatusScreen>
  );
}
