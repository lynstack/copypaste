import type { Locale } from "../locale";
import { en, type Messages } from "./en";
import { vi } from "./vi";

/** Every language's catalog. A new language is a new catalog here and in `LOCALES`. */
export const MESSAGES: Record<Locale, Messages> = { en, vi };
export type { Messages };
export type { HostOffers } from "./en/home";
