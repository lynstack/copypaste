"use client";

import { isShortPassphrase, PASSPHRASE_ADVISED_CHARACTERS } from "@copypaste/core/limits";
import { cva } from "@lynstack/class-recipe";
import { useId, useState } from "react";
import { generatePassphrase } from "#/shared/crypto";
import { useMessages } from "#/shared/i18n";
import { AlertIcon, Button, CopyButton, CopyIcon, RefreshIcon, useAnnouncement } from "#/shared/ui";

/** The line under a new passphrase's field: plain advice, or a warning once it applies. */
export const passphraseAdvice = cva({
  base: "flex items-start gap-1 text-xs",
  variants: {
    warns: { true: "font-medium text-warning-foreground", false: "text-muted-foreground" },
  },
});

/**
 * The row of actions under that line. A link-like button alone starts where the line's words do,
 * its padding outside the column; after the copy button it keeps its place.
 */
export const passphraseActions = cva({
  base: "flex flex-wrap items-center gap-1.5",
  variants: { copies: { true: "", false: "-ml-2" } },
});

/**
 * What a field for a new passphrase needs beside its text, `value`, which `onChange` sets: `field`
 * for its `PasswordInput`, and `aid` for the `NewPassphraseAid` under it. A passphrase generated
 * replaces the text and shows in the field, as the person has never seen it; once the text no
 * longer holds it (emptied, or typed over), what is typed hides again. Whoever holds `value` calls
 * this, so the two outlive together a panel that closes over the field.
 */
export function useNewPassphrase(value: string, onChange: (passphrase: string) => void) {
  const [generated, setGenerated] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const adviceId = useId();
  if (generated !== null && !value.includes(generated)) {
    setGenerated(null);
    setVisible(false);
  }
  return {
    field: { visible, onVisibleChange: setVisible, "aria-describedby": adviceId },
    aid: {
      adviceId,
      value,
      isGenerated: value === generated,
      onGenerate: () => {
        const passphrase = generatePassphrase();
        setGenerated(passphrase);
        setVisible(true);
        onChange(passphrase);
      },
    },
  };
}

/** What `useNewPassphrase` gives, for a field drawn below the component that holds its text. */
export type NewPassphrase = ReturnType<typeof useNewPassphrase>;

/**
 * Under a new passphrase's field (`useNewPassphrase`): a line that says to use a long one, warns
 * that the one typed is short (`isShortPassphrase`), or says to copy the one generated now; then
 * the button that generates one, after a button that copies the one generated. A warning is read
 * to screen readers as it appears. It never calls a passphrase strong: its length is all the page
 * knows of what a person typed.
 */
export function NewPassphraseAid({
  adviceId,
  value,
  isGenerated,
  onGenerate,
}: NewPassphrase["aid"]) {
  const t = useMessages().clipCommon.newPassphrase;
  const short = value !== "" && isShortPassphrase(value);
  const warning = isGenerated ? t.copyNow : short ? t.short(PASSPHRASE_ADVISED_CHARACTERS) : null;
  // Each passphrase generated is one to copy: said again for another.
  useAnnouncement(warning ?? "", { key: isGenerated ? value : warning });
  return (
    <div className="flex flex-col gap-2">
      <p id={adviceId} className={passphraseAdvice({ warns: warning !== null })}>
        {warning !== null && <AlertIcon />}
        {warning ?? t.advice(PASSPHRASE_ADVISED_CHARACTERS)}
      </p>
      <div className={passphraseActions({ copies: isGenerated })}>
        {isGenerated && <CopyButton size="xs" label={t.copy} value={value} icon={<CopyIcon />} />}
        <Button variant="link" size="xs" onClick={onGenerate}>
          <RefreshIcon />
          {isGenerated ? t.generateAnother : t.generate}
        </Button>
      </div>
    </div>
  );
}
