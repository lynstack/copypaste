"use client";

import { ChevronDownIcon } from "@lynstack/gom-react/icons/chevron-down";
import { LOCALES, MESSAGES, useLocale, useMessages, type Locale } from "#/shared/i18n";
import { buttonVariants, RadioMenu, SegmentedControl } from "#/shared/ui";
import { LanguageFlag } from "./language-flag";

/** Every language, each named in itself beside its flag, so a reader of any can find it. */
const LANGUAGES = LOCALES.map((locale) => ({
  value: locale,
  label: MESSAGES[locale].language.name,
  icon: <LanguageFlag locale={locale} />,
  lang: locale,
}));

/** The header's language menu: its button shows the language's flag and code, named in full. */
export function LanguageMenu() {
  const { locale, setLocale } = useLocale();
  const m = useMessages();
  return (
    <RadioMenu<Locale>
      align="end"
      className="w-48"
      label={m.site.languageMenu}
      triggerLabel={m.site.languageButton(m.language.code, m.language.name)}
      triggerClassName={buttonVariants({ variant: "ghost" })}
      trigger={
        <>
          <LanguageFlag locale={locale} />
          {m.language.code}
          <ChevronDownIcon />
        </>
      }
      value={locale}
      options={LANGUAGES}
      onValueChange={setLocale}
    />
  );
}

/** The languages as one row of choices, for the phone's menu sheet. */
export function LanguageChoiceRow() {
  const { locale, setLocale } = useLocale();
  const m = useMessages();
  return (
    <SegmentedControl<Locale>
      label={m.site.languageMenu}
      value={locale}
      options={LANGUAGES}
      onValueChange={setLocale}
    />
  );
}
