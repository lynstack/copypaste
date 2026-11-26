/** The languages the app speaks, each a segment of its pages' routes (`/copypaste-app/en/…`). */
export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
