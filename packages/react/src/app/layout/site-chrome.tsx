"use client";

import { ThemeSwitch } from "#/app/theme";
import { clientConfig, pagePath, SITE_NAME } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import { Logo, PlusIcon, PRESSABLE } from "#/shared/ui";
import { LanguageSwitch } from "./language-switch";

export function SiteHeader() {
  const m = useMessages();
  return (
    <header className="border-b border-border">
      <div className="page-width flex h-14 items-center justify-between gap-2">
        <Link
          href={pagePath("/")}
          className="flex items-center gap-2 font-semibold tracking-tight pointer-coarse:min-h-11"
        >
          <Logo className="size-7" />
          {SITE_NAME}
        </Link>
        <nav className="flex items-center gap-3">
          <LanguageSwitch />
          <Link
            href={pagePath("/")}
            className={`inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-medium whitespace-nowrap text-primary hover:bg-primary/15 pointer-coarse:min-h-11 ${PRESSABLE}`}
          >
            <PlusIcon />
            {m.site.newClip}
          </Link>
          <ThemeSwitch />
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const m = useMessages();
  const { abuseEmail } = clientConfig();
  return (
    <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted-foreground">
      <p>{m.site.footer}</p>
      {abuseEmail && (
        // On touch the address gets its own row, so its 44 px target never covers the line above.
        <p className="mt-1 pointer-coarse:flex pointer-coarse:flex-col pointer-coarse:items-center pointer-coarse:gap-1">
          {m.site.reportAbuse}{" "}
          <a
            href={`mailto:${abuseEmail}`}
            className="underline hover:text-foreground pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          >
            {abuseEmail}
          </a>
        </p>
      )}
    </footer>
  );
}
