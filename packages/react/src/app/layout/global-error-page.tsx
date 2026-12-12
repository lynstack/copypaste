"use client";

import { useSyncExternalStore } from "react";
import { DocumentTheme } from "#/app/theme";
import { ErrorPage } from "#/pages/error";
import { browserLocale, DEFAULT_LOCALE, LocaleProvider, MESSAGES } from "#/shared/i18n";
import { ClientConfigProvider } from "#/shared/ui";

const noSubscribe = () => () => {};

/**
 * Replaces the whole document when the root layout itself fails (Next.js's
 * `app/global-error.tsx`); its way home is the host's link, from a `NavigationProvider` around it.
 * `documentClassName`: the `<html>` classes the host's fonts and base rendering need.
 * `basePath`: the path the app is mounted under (`ClientConfig.basePath`), which the layout that
 * failed would have given.
 */
export function GlobalErrorPage({
  documentClassName,
  basePath,
  ...props
}: {
  error: unknown;
  retry: () => void;
  documentClassName: string;
  basePath: string;
}) {
  const locale = useSyncExternalStore(noSubscribe, browserLocale, () => DEFAULT_LOCALE);
  return (
    <html lang={locale} className={documentClassName} suppressHydrationWarning>
      <head>
        <DocumentTheme />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        {/* Without the site's name, which the layout that failed would have given. */}
        <title>{MESSAGES[locale].common.somethingWrong}</title>
        <ClientConfigProvider config={{ basePath }}>
          <LocaleProvider key={locale} locale={locale}>
            <ErrorPage {...props} source="root" />
          </LocaleProvider>
        </ClientConfigProvider>
      </body>
    </html>
  );
}
