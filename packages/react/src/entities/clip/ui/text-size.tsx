"use client";

import { textBytes } from "@copypaste/core/text-size";
import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { useSiteLimits } from "#/shared/api";
import { formatSize, useLocale, useMessages } from "#/shared/i18n";

/**
 * The text's size against the site's limit, once it passes half of it; null before, and while
 * the tab knows no limits.
 */
export function TextSize({ text }: { text: string }) {
  const t = useMessages().clipCommon;
  const { locale } = useLocale();
  const maxBytes = useSiteLimits()?.maxTextBytes;
  if (maxBytes === undefined) return null;
  const shownFrom = maxBytes / 2;
  // A UTF-16 code unit takes at most 3 UTF-8 bytes: short text needs no encoding.
  if (text.length * 3 < shownFrom) return null;
  const bytes = textBytes(text);
  if (bytes < shownFrom) return null;
  const limit = formatSize(maxBytes, locale);
  if (bytes <= maxBytes) {
    return <span className="tabular-nums">{t.sizeOf(formatSize(bytes, locale), limit)}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-destructive tabular-nums">
      <AlertIcon className="size-3.5" />
      {t.sizeOver(formatSize(bytes, locale), limit)}
    </span>
  );
}
