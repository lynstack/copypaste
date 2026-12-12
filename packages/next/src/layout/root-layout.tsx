import type { SiteConfig } from "@copypaste/host/config";
import { RELEASE_TAG } from "@copypaste/host/release";
import { NewVersionNotice, ShareWorker, SiteFooter, SiteHeader } from "@copypaste/react/app/layout";
import { DocumentTheme } from "@copypaste/react/app/theme";
import { siteNameOf, titleIn } from "@copypaste/react/shared/config";
import {
  isLocale,
  LocaleProvider,
  LOCALES,
  MESSAGES,
  type Locale,
} from "@copypaste/react/shared/i18n";
import { ClientConfigProvider } from "@copypaste/react/shared/ui";
import { brandStyle } from "@copypaste/ui/brand";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { lang } from "next/root-params";
import type { ComponentType, ReactNode } from "react";
import { ManifestLink } from "./manifest-link";
import { NextNavigation } from "./next-navigation";

/** Each language is prerendered; `localeRewrites` picks one for every request. */
function generateStaticParams() {
  return LOCALES.map((locale) => ({ lang: locale }));
}

async function pageLocale(): Promise<Locale> {
  const locale = await lang();
  if (!isLocale(locale)) notFound();
  return locale;
}

/**
 * The root layout on `config`: the app's shell, and its default metadata. `documentClassName`: the
 * `<html>` classes the host's fonts and base rendering need, as its stylesheet and `next/font` are
 * its own. `realtimeClients`: the transports the host installs for live sync, the component
 * `createRealtimeClients` makes in a `"use client"` file of its own. `bodyEnd`: what the host
 * adds after the app in every page's body, such as its analytics, which takes its address from
 * `@copypaste/host/privacy`. `logo`: the site's mark, which the header and footer show before its
 * name, sized to fill a square (an `<svg>` or `<img>`); absent, the app's.
 */
export function createRootLayout(
  config: SiteConfig,
  {
    documentClassName,
    realtimeClients: RealtimeClients,
    bodyEnd,
    logo,
  }: {
    documentClassName: string;
    realtimeClients: ComponentType;
    bodyEnd?: () => ReactNode;
    logo?: ReactNode;
  },
) {
  /**
   * Default title and description; pages may override them, and a page's own title is followed by
   * the site's name. Prerendered, before the site's settings are read, so they name no files: the
   * home page names them once it knows the site takes them.
   */
  async function generateMetadata(): Promise<Metadata> {
    const { site } = MESSAGES[await pageLocale()];
    const name = siteNameOf(config.client());
    return {
      metadataBase: config.site.url(),
      title: { default: site.title(name, false), template: titleIn(name, "%s") },
      description: site.description,
    };
  }

  /**
   * App shell (fonts, header, footer); re-exported as the root
   * `app/copypaste-app/[lang]/layout.tsx`.
   */
  async function RootLayout({ children }: { children: ReactNode }) {
    const locale = await pageLocale();
    const brand = brandStyle(config.site.brand?.() ?? {});
    return (
      // The theme script sets a class React doesn't know about.
      <html lang={locale} className={documentClassName} suppressHydrationWarning>
        <head>
          <DocumentTheme />
          {brand && <style>{brand}</style>}
          <ManifestLink basePath={config.client().basePath} />
        </head>
        <body className="flex min-h-full flex-col font-sans">
          <ClientConfigProvider config={config.client()}>
            <RealtimeClients />
            <NextNavigation>
              <LocaleProvider locale={locale}>
                <SiteHeader logo={logo} />
                <NewVersionNotice version={config.site.deploymentId()} />
                <div className="flex flex-1 flex-col">{children}</div>
                <SiteFooter release={RELEASE_TAG} logo={logo} />
              </LocaleProvider>
            </NextNavigation>
            <ShareWorker />
          </ClientConfigProvider>
          {bodyEnd?.()}
        </body>
      </html>
    );
  }

  return { RootLayout, generateMetadata, generateStaticParams };
}
