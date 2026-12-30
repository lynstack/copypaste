"use client";

import { CheckIcon } from "@lynstack/gom-react/icons/check";
import { ChevronDownIcon } from "@lynstack/gom-react/icons/chevron-down";
import { ClockIcon } from "@lynstack/gom-react/icons/clock";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { RenewIcon } from "@lynstack/gom-react/icons/renew";
import type { ReactNode } from "react";
import { type NewPassphrase, NewPassphraseAid } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import type { Lifetime } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { useMatchesMedia } from "#/shared/lib";
import {
  buttonVariants,
  CONTROL_HEIGHT,
  PasswordInput,
  Popover,
  RadioMenu,
  SegmentedControl,
  Sheet,
  skeletonRecipe,
  useSheet,
} from "#/shared/ui";

/** How the new clip is encrypted: not, under a passphrase, or by its secret link's key. */
export type Encryption = "off" | "passphrase" | "secretLink";

/** A `RadioMenu` value is a string; this one stands for a clip kept while in use (null). */
const KEPT_WHILE_USED = "kept-while-used";
const optionValue = (lifetime: Lifetime) =>
  lifetime === null ? KEPT_WHILE_USED : String(lifetime);
const fromOptionValue = (value: string): Lifetime =>
  value === KEPT_WHILE_USED ? null : Number(value);

/** Below Tailwind's `sm`, where the encryption's choices open in a sheet. */
const PHONE = "(max-width: 39.98rem)";

/** One of the paste box's options, in gom's look of what is on once a choice is made. */
const optionButton = (on: boolean) =>
  buttonVariants({ variant: on ? "active" : "secondary", size: "md", className: "min-w-0" });

/** The words of a chip that a phone shows as its icon alone; screen readers read them still. */
const ChipWords = ({ children }: { children: ReactNode }) => (
  <span className="truncate max-sm:sr-only">{children}</span>
);

/**
 * On a phone, where a chip shows its icon alone, a check that it is on: its color is never the
 * only sign. Wider, its words say so.
 */
const OnMark = () => (
  <span aria-hidden className="flex sm:hidden">
    <CheckIcon />
  </span>
);

/**
 * The new clip's expiry, burn-after-read and encryption, as three chips under the text: each
 * says what is chosen, and opens or toggles it in place.
 */
export function CreateOptions({
  lifetime,
  onLifetime,
  burn,
  onBurn,
  encryption,
  onEncryption,
  passphrase,
  onPassphrase,
  newPassphrase,
  encryptionOpen,
  onEncryptionOpen,
  formId,
}: {
  /** The lifetime chosen; undefined: the site's default, which the server gives. */
  lifetime: Lifetime | undefined;
  onLifetime: (lifetime: Lifetime) => void;
  burn: boolean;
  onBurn: (burn: boolean) => void;
  encryption: Encryption;
  onEncryption: (encryption: Encryption) => void;
  passphrase: string;
  onPassphrase: (passphrase: string) => void;
  /** `useNewPassphrase` of `passphrase` and `onPassphrase`. */
  newPassphrase: NewPassphrase;
  /** The encryption's panel is open; the form closes it to create, so it hides no result. */
  encryptionOpen: boolean;
  onEncryptionOpen: (open: boolean) => void;
  /** The form's id: the encryption's panel opens outside it, and Enter in its field submits it. */
  formId: string;
}) {
  const t = useMessages().clipCommon;
  return (
    <>
      <LifetimeChip lifetime={lifetime} onLifetime={onLifetime} />
      <button
        type="button"
        aria-pressed={burn}
        className={optionButton(burn)}
        onClick={() => onBurn(!burn)}
      >
        <FlameIcon />
        <ChipWords>{t.burn.label}</ChipWords>
        {burn && <OnMark />}
      </button>
      <EncryptionChip
        encryption={encryption}
        onEncryption={onEncryption}
        passphrase={passphrase}
        onPassphrase={onPassphrase}
        newPassphrase={newPassphrase}
        formId={formId}
        open={encryptionOpen}
        onOpenChange={onEncryptionOpen}
      />
    </>
  );
}

/** The lifetime: a menu of the site's, the chip naming the one chosen (or the site's default). */
function LifetimeChip({
  lifetime,
  onLifetime,
}: {
  lifetime: Lifetime | undefined;
  onLifetime: (lifetime: Lifetime) => void;
}) {
  const m = useMessages();
  const t = m.home.create;
  const limits = useSiteLimits();
  // Until the tab knows the site's default, a lifetime not chosen is only a placeholder.
  const shown = lifetime === undefined ? limits?.defaultLifetime : lifetime;
  if (limits === null || shown === undefined) {
    return (
      <span
        className={skeletonRecipe({ shape: "box", className: `${CONTROL_HEIGHT.chip} w-24` })}
      />
    );
  }
  const kept = shown === null;
  const span = kept ? m.clipCommon.keptWhileUsed : m.time.span(shown);
  return (
    <RadioMenu
      label={t.expires}
      triggerLabel={kept ? span : t.expiresAfter(span)}
      triggerClassName={optionButton(lifetime !== undefined)}
      trigger={
        <>
          {kept ? <RenewIcon /> : <ClockIcon />}
          <span className="truncate">{span}</span>
          <ChevronDownIcon />
        </>
      }
      value={optionValue(shown)}
      options={limits.lifetimes.map((minutes) => ({
        value: optionValue(minutes),
        label:
          minutes === null ? t.unused(limits.keptWhileUsedDays) : t.after(m.time.span(minutes)),
      }))}
      onValueChange={(value) => onLifetime(fromOptionValue(value))}
    />
  );
}

type EncryptionProps = {
  encryption: Encryption;
  onEncryption: (encryption: Encryption) => void;
  passphrase: string;
  onPassphrase: (passphrase: string) => void;
  /** The passphrase's field, of `passphrase`: held with it, as the panel closes over the field. */
  newPassphrase: NewPassphrase;
  formId: string;
};

/**
 * Encryption: a chip naming how the clip will be encrypted, which opens the choice in a popover,
 * in a sheet on a phone. A passphrase chosen but not typed encrypts nothing yet: the chip shows it
 * off, and the form won't create the clip until one is typed or encryption turned off.
 */
function EncryptionChip({
  open,
  onOpenChange,
  ...choice
}: EncryptionProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const m = useMessages();
  const t = m.home.create.encryption;
  const phone = useMatchesMedia(PHONE, false);
  const sheet = useSheet({ open, onOpenChange: (details) => onOpenChange(details.open) });
  const encrypts = encrypting(choice);
  const chip = (
    <>
      <LockIcon />
      <ChipWords>{encrypts ? t[choice.encryption] : t.label}</ChipWords>
      {encrypts && <OnMark />}
      <ChevronDownIcon />
    </>
  );
  const chipName = encrypts ? `${t.label}: ${t[choice.encryption]}` : t.label;
  if (!phone) {
    return (
      <Popover
        label={t.label}
        triggerLabel={chipName}
        trigger={chip}
        triggerClassName={optionButton(encrypts)}
        className="flex w-80 flex-col gap-3 p-3"
        open={open}
        onOpenChange={onOpenChange}
      >
        <EncryptionChoice {...choice} />
      </Popover>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label={chipName}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={optionButton(encrypts)}
        onClick={() => onOpenChange(true)}
      >
        {chip}
      </button>
      <Sheet value={sheet} title={t.label} closeLabel={m.common.close}>
        <div className="flex flex-col gap-3">
          <EncryptionChoice {...choice} titled />
        </div>
      </Sheet>
    </>
  );
}

/** Whether the clip will be encrypted as chosen: a passphrase chosen counts once typed. */
const encrypting = ({
  encryption,
  passphrase,
}: Pick<EncryptionProps, "encryption" | "passphrase">) =>
  encryption === "secretLink" || (encryption === "passphrase" && passphrase !== "");

/** The ways to encrypt, then a passphrase's field, or what a secret link does. */
function EncryptionChoice({
  encryption,
  onEncryption,
  passphrase,
  onPassphrase,
  titled = false,
  newPassphrase: fresh,
  formId,
}: EncryptionProps & { titled?: boolean }) {
  const m = useMessages();
  const t = m.home.create;
  const ways = (["off", "passphrase", "secretLink"] as const).map((way) => ({
    value: way,
    label: t.encryption[way],
  }));
  return (
    <>
      <SegmentedControl<Encryption>
        label={t.encryption.label}
        value={encryption}
        options={ways}
        onValueChange={onEncryption}
        labelHidden={titled}
      />
      {encryption === "passphrase" && (
        <div className="flex flex-col gap-2.5">
          <PasswordInput
            {...fresh.field}
            form={formId}
            value={passphrase}
            onChange={(e) => onPassphrase(e.target.value)}
            placeholder={t.encryption.passphrase}
            label={t.encryption.passphrase}
            autoComplete="new-password"
          />
          <NewPassphraseAid {...fresh.aid} />
          <span className="text-xs text-muted-foreground">{m.clipCommon.shareSeparately}</span>
        </div>
      )}
      {encryption === "secretLink" && (
        <p className="text-xs text-muted-foreground">{t.secretLinkHint}</p>
      )}
    </>
  );
}
