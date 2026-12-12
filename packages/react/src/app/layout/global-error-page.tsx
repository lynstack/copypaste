"use client";

import { useSyncExternalStore } from "react";
import { DocumentTheme } from "#/app/theme";
import { ErrorPage } from "#/pages/error";
import {
  browserLocale,
  DEFAULT_LOCALE,
  LocaleProvider,
  MESSAGES,
  type Locale,
} from "#/shared/i18n";
import { ClientConfigProvider } from "#/shared/ui";

const noSubscribe = () => () => {};

/**
 * Replaces the whole document when the root layout itself fails (Next.js's
 * `app/global-error.tsx`); its way home is the host's link, from a `NavigationProvider` around it.
 * `documentClassName`: the `<html>` classes the host's fonts and base rendering need.
 * `basePath` and `defaultLocale`: the path the app is mounted under and the site's language
 * (`ClientConfig`'s), which the layout that failed would have given; absent, `DEFAULT_LOCALE`.
 */
export function GlobalErrorPage({
  documentClassName,
  basePath,
  defaultLocale = DEFAULT_LOCALE,
  ...props
}: {
  error: unknown;
  retry: () => void;
  documentClassName: string;
  basePath: string;
  defaultLocale?: Locale;
}) {
  const locale = useSyncExternalStore(
    noSubscribe,
    () => browserLocale(defaultLocale),
    () => defaultLocale,
  );
  return (
    <html lang={locale} className={documentClassName} suppressHydrationWarning>
      <head>
        <DocumentTheme />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        {/* Without the site's name, which the layout that failed would have given. */}
        <title>{MESSAGES[locale].common.somethingWrong}</title>
        <ClientConfigProvider config={{ basePath, defaultLocale }}>
          <LocaleProvider key={locale} locale={locale}>
            <ErrorPage {...props} source="root" />
          </LocaleProvider>
        </ClientConfigProvider>
      </body>
    </html>
  );
}
