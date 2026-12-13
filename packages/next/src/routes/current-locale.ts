import { FALLBACK_LOCALE, isLocale, type Locale } from "@copypaste/react/shared/i18n";
import { lang } from "next/root-params";

/**
 * The language the page renders in: its `[lang]` root param. A param the app doesn't speak never
 * renders, as the root layout answers it with a 404 (`createRootLayout`); `FALLBACK_LOCALE` only
 * gives the type a value for it.
 */
export async function currentLocale(): Promise<Locale> {
  const current = await lang();
  return isLocale(current) ? current : FALLBACK_LOCALE;
}
