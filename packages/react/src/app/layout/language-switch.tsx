"use client";

import { LOCALES, MESSAGES, useLocale } from "#/shared/i18n";
import { LanguageFlag } from "./language-flag";

/**
 * Offers every other language, each named in itself beside its flag, so a reader of any can find
 * it; on a phone's narrow header, the flag alone shows, the name still read out.
 */
export function LanguageSwitch() {
  const { locale, setLocale } = useLocale();
  return LOCALES.filter((other) => other !== locale).map((other) => (
    <button
      key={other}
      type="button"
      lang={other}
      className="inline-flex min-h-6 min-w-6 items-center justify-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11"
      onClick={() => setLocale(other)}
    >
      <LanguageFlag locale={other} />
      <span className="max-sm:sr-only">{MESSAGES[other].language.name}</span>
    </button>
  ));
}
