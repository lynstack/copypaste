import type { SiteLimits } from "@copypaste/core/limits";
import { pasteOverflows, textFits } from "@copypaste/core/text-size";

/**
 * Whether `text` fits the site's text limit, `limits` as the tab's record holds them; true while
 * it holds none, as the server then decides.
 */
export const textFitsSite = (text: string, limits: SiteLimits | null): boolean =>
  limits === null || textFits(text, limits.maxTextBytes);

/**
 * Whether pasting `pasted` over `selection` of `text` is what takes it over the site's text
 * limit; false while the tab's record holds no limits, as the server then decides.
 */
export const pasteOverflowsSite = (
  text: string,
  selection: readonly [number, number],
  pasted: string,
  limits: SiteLimits | null,
): boolean => limits !== null && pasteOverflows(text, selection, pasted, limits.maxTextBytes);

/**
 * The site's text limit (`maxTextBytes`) `text` is over, which only known limits can tell; null
 * while it fits, or while the tab's record holds no limits.
 */
export const textOverLimit = (text: string, limits: SiteLimits | null): number | null =>
  limits && !textFitsSite(text, limits) ? limits.maxTextBytes : null;
