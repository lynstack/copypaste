"use client";

import { cva } from "@lynstack/class-recipe";
import type { ReactNode } from "react";
import { type NewPassphrase, NewPassphraseAid } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import type { Lifetime } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { useMatchesMedia } from "#/shared/lib";
import {
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  CONTROL_HEIGHT,
  FlameIcon,
  LockIcon,
  PasswordInput,
  Popover,
  PRESSABLE,
  RadioMenu,
  RenewIcon,
  SegmentedControl,
  Sheet,
  skeletonVariants,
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

/**
 * A chip of the paste box's options: on (a choice made) in the primary's soft fill and edge, so
 * a glance tells it, besides its words or pressed state.
 */
export const optionChip = cva({
  base: `inline-flex ${CONTROL_HEIGHT.chip} min-w-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-medium ${PRESSABLE}`,
  variants: {
    on: {
      true: "border-primary bg-primary/10 text-primary hover:bg-primary/15",
      false: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/70",
    },
  },
});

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
}) {
  const t = useMessages().clipCommon;
  return (
    <>
      <LifetimeChip lifetime={lifetime} onLifetime={onLifetime} />
      <button
        type="button"
        aria-pressed={burn}
        className={optionChip({ on: burn })}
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
    return <span className={skeletonVariants({ className: `${CONTROL_HEIGHT.chip} w-24` })} />;
  }
  const kept = shown === null;
  const span = kept ? m.clipCommon.keptWhileUsed : m.time.span(shown);
  return (
    <RadioMenu
      label={t.expires}
      triggerLabel={kept ? span : t.expiresAfter(span)}
      triggerClassName={optionChip({ on: lifetime !== undefined })}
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
        triggerClassName={optionChip({ on: encrypts })}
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
        className={optionChip({ on: encrypts })}
        onClick={() => onOpenChange(true)}
      >
        {chip}
      </button>
      <Sheet value={sheet} title={t.label} closeLabel={m.common.close}>
        <div className="flex flex-col gap-3 px-4 pt-2">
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
            value={passphrase}
            onChange={(e) => onPassphrase(e.target.value)}
            placeholder={t.encryption.passphrase}
            aria-label={t.encryption.passphrase}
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
