import { FALLBACK_LOCALE, isLocale, type Locale } from "@copypaste/react/shared/i18n";
import { lang } from "next/root-params";

/**
 * The language the page renders in: its `[lang]` root param, or `FALLBACK_LOCALE` for one the
 * app doesn't speak.
 */
export async function currentLocale(): Promise<Locale> {
  const current = await lang();
  return isLocale(current) ? current : FALLBACK_LOCALE;
}
