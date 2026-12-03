"use client";

import { BurnToggle } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import type { Lifetime } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import {
  buttonVariants,
  ChevronDownIcon,
  ClockIcon,
  CONTROL_HEIGHT,
  FlameIcon,
  inputVariants,
  LockIcon,
  RenewIcon,
  PasswordInput,
  Popover,
  skeletonVariants,
  Switch,
} from "#/shared/ui";

/** `<select>` values are strings; this one stands for a clip kept while in use (lifetime null). */
const KEPT_WHILE_USED = "kept-while-used";

/** A lifetime as a `<select>` value. */
const optionValue = (lifetime: Lifetime) =>
  lifetime === null ? KEPT_WHILE_USED : String(lifetime);
const fromOptionValue = (value: string): Lifetime =>
  value === KEPT_WHILE_USED ? null : Number(value);

/**
 * The new clip's expiry, burn-after-read and encryption (a passphrase, or a secret link in place
 * of one), behind one button that sums up what is chosen, so the form stays one row until someone
 * wants to change them.
 */
export function CreateOptions({
  lifetime,
  onLifetime,
  burn,
  onBurn,
  passphrase,
  onPassphrase,
  secretLink,
  onSecretLink,
  open,
  onOpenChange,
}: {
  /** The lifetime chosen; undefined: the site's default, which the server gives. */
  lifetime: Lifetime | undefined;
  onLifetime: (lifetime: Lifetime) => void;
  burn: boolean;
  onBurn: (burn: boolean) => void;
  passphrase: string;
  onPassphrase: (passphrase: string) => void;
  /** Encrypted with a secret link's key, in place of the passphrase, which is then left out. */
  secretLink: boolean;
  onSecretLink: (on: boolean) => void;
  /** The panel is open; the form closes it to create, so it hides no error or result. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const m = useMessages();
  const t = m.home.create;
  const limits = useSiteLimits();
  // Until the tab knows the site's default, a lifetime not chosen is only a placeholder.
  const shown = lifetime === undefined ? limits?.defaultLifetime : lifetime;
  const never = shown === null;
  const span = shown === undefined ? null : never ? m.clipCommon.keptWhileUsed : m.time.span(shown);
  // Read in full by screen readers; shown short, with icons, so it fits beside Create.
  const spoken = [
    span !== null && (never ? span : t.expiresAfter(span)),
    burn && m.clipCommon.burn.label,
    secretLink ? t.secretLink : passphrase && t.passphraseSet,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Popover
      label={t.options}
      open={open}
      onOpenChange={onOpenChange}
      className="flex w-80 flex-col gap-4 p-3"
      triggerClassName={buttonVariants({ variant: "secondary", className: "min-w-0" })}
      trigger={
        <>
          <span className="sr-only">
            {t.options}: {spoken}
          </span>
          <span aria-hidden className="flex min-w-0 items-center gap-1.5">
            {never ? <RenewIcon /> : <ClockIcon />}
            {span === null ? (
              <span className={skeletonVariants({ className: "h-4 w-16" })} />
            ) : (
              <span className="truncate">{span}</span>
            )}
            {burn && <FlameIcon />}
            {(secretLink || passphrase) && <LockIcon />}
          </span>
          <ChevronDownIcon />
        </>
      }
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t.expires}</span>
        {limits === null || shown === undefined ? (
          <span className={skeletonVariants({ className: `w-full ${CONTROL_HEIGHT.default}` })} />
        ) : (
          <select
            value={optionValue(shown)}
            onChange={(e) => onLifetime(fromOptionValue(e.target.value))}
            className={inputVariants()}
          >
            {limits.lifetimes.map((minutes) => (
              <option key={optionValue(minutes)} value={optionValue(minutes)}>
                {minutes === null
                  ? t.unused(limits.keptWhileUsedDays)
                  : t.after(m.time.span(minutes))}
              </option>
            ))}
          </select>
        )}
      </label>
      <BurnToggle on={burn} onToggle={() => onBurn(!burn)} />
      <Switch
        checked={secretLink}
        onCheckedChange={() => onSecretLink(!secretLink)}
        label={
          <>
            <LockIcon />
            {t.secretLink}
          </>
        }
        description={t.secretLinkHint}
        className="pointer-coarse:min-h-11"
      />
      {/* One way to open the new clip: its link's key, or else a passphrase. */}
      {!secretLink && (
        <div className="flex flex-col gap-1.5">
          <PasswordInput
            value={passphrase}
            onChange={(e) => onPassphrase(e.target.value)}
            placeholder={t.passphrase}
            aria-label={t.passphrase}
            autoComplete="new-password"
          />
          <span className="text-xs text-muted-foreground">{m.clipCommon.shareSeparately}</span>
        </div>
      )}
    </Popover>
  );
}
