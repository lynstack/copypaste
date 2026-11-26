import type { Locale } from "./locale";

/** Human-readable byte size in `locale`, e.g. "1.5 MB" in English, "1,5 MB" in Vietnamese. */
export function formatSize(bytes: number, locale: Locale): string {
  const [value, unit] =
    bytes < 1024
      ? [bytes, "B"]
      : bytes < 1024 * 1024
        ? [bytes / 1024, "KB"]
        : [bytes / 1024 / 1024, "MB"];
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}
