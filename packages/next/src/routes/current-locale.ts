import { DEFAULT_LOCALE, isLocale, type Locale } from "@copypaste/react/shared/i18n";
import { lang } from "next/root-params";

/** The language the page renders in: its `[lang]` root param, the default for one unknown. */
export async function currentLocale(): Promise<Locale> {
  const current = await lang();
  return isLocale(current) ? current : DEFAULT_LOCALE;
}
