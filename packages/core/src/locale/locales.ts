/** The languages the app speaks, each a segment of its pages' routes (`/copypaste-app/en/…`). */
export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
/** The library's own fallback language; a site's language is `defaultLocale()`. */
export const FALLBACK_LOCALE: Locale = "en";
