import type { Locale } from "./locale";

/** `percent`, a count of hundredths, as `locale` writes a share: "42%". */
export const formatPercent = (percent: number, locale: Locale): string =>
  new Intl.NumberFormat(locale, { style: "percent" }).format(percent / 100);
