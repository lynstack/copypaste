"use client";

import { MenuIcon } from "@lynstack/gom-react/icons/menu";
import { PlusIcon } from "@lynstack/gom-react/icons/plus";
import { SearchIcon } from "@lynstack/gom-react/icons/search";
import { Fragment, useState, type MouseEvent, type ReactNode } from "react";
import { ThemeChoiceRow, ThemeSwitch } from "#/app/theme";
import { OpenClipByName } from "#/entities/clip";
import { clientConfig, LEGAL_LINK_KINDS, pagePath, siteName } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { requestNewClip } from "#/shared/lib";
import { Link, useRouter } from "#/shared/navigation";
import { buttonVariants, iconButtonVariants, Logo, Popover, Sheet, useSheet } from "#/shared/ui";
import { LanguageChoiceRow, LanguageMenu } from "./language-switch";
import { ReportAbuse } from "./report-abuse";

/** A press that asks the browser for a new tab or window, which New clip leaves to it. */
const opensElsewhere = (e: MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/**
 * New clip: a link home (a plain anchor, as the host's link takes no press of its own), whose
 * press puts the caret in the home page's paste box, on it or once
 * it shows (`requestNewClip`). `compact`, on a phone: its icon alone, named for screen readers.
 */
function NewClipButton({ compact = false }: { compact?: boolean }) {
  const m = useMessages();
  const router = useRouter();
  const home = pagePath("/");
  return (
    <a
      href={home}
      aria-label={compact ? m.site.newClip : undefined}
      onClick={(e) => {
        if (opensElsewhere(e)) return;
        e.preventDefault();
        requestNewClip(() => router.push(home));
      }}
      className={
        compact
          ? iconButtonVariants({ variant: "primary" })
          : buttonVariants({ className: "whitespace-nowrap" })
      }
    >
      <PlusIcon />
      {!compact && m.site.newClip}
    </a>
  );
}

/** From `sm` to `lg`, where the field doesn't fit: a button that shows it in a popover. */
function OpenClipPopover() {
  const t = useMessages().site.openClip;
  const [open, setOpen] = useState(false);
  return (
    <Popover
      align="end"
      label={t.label}
      trigger={<SearchIcon />}
      triggerLabel={t.search}
      triggerClassName={iconButtonVariants()}
      className="w-80 p-3"
      open={open}
      onOpenChange={setOpen}
    >
      <OpenClipByName layout="stacked" onOpened={() => setOpen(false)} />
    </Popover>
  );
}

/** Below `sm`: a button opening a sheet with the field, the language and the theme. */
function PhoneMenu() {
  const m = useMessages();
  const sheet = useSheet();
  return (
    <>
      <button
        type="button"
        aria-label={m.site.menu}
        aria-haspopup="dialog"
        aria-expanded={sheet.open}
        onClick={() => sheet.setOpen(true)}
        className={iconButtonVariants({ variant: "secondary" })}
      >
        <MenuIcon />
      </button>
      <Sheet value={sheet} title={m.site.menu} closeLabel={m.common.close}>
        <div className="flex flex-col gap-5">
          <OpenClipByName layout="stacked" onOpened={() => sheet.setOpen(false)} />
          <LanguageChoiceRow />
          <ThemeChoiceRow />
        </div>
      </Sheet>
    </>
  );
}

/**
 * The site's mark before its name, `size` square: the host's `logo`, which fills it, else the
 * app's. Hidden from screen readers, as the name beside it says the same.
 */
function SiteMark({ logo, size }: { logo?: ReactNode; size: string }) {
  if (logo === undefined) return <Logo className={size} />;
  return (
    <span aria-hidden="true" className={`flex shrink-0 ${size} [&>*]:size-full`}>
      {logo}
    </span>
  );
}

/**
 * The site's header: home by its mark (`logo`, the host's, else the app's) and name; opening a
 * clip by name (a field from `lg`, a popover's from `sm`, the menu's below); the language and the
 * theme (in the menu below `sm`); New clip. Every control is one height, and what each opens
 * floats over the page.
 */
export function SiteHeader({ logo }: { logo?: ReactNode }) {
  return (
    <header className="border-b border-border">
      <div className="page-width flex h-14 items-center gap-2">
        <Link
          href={pagePath("/")}
          className="mr-auto flex items-center gap-2 font-semibold tracking-tight pointer-coarse:min-h-11"
        >
          <SiteMark logo={logo} size="size-7" />
          {siteName()}
        </Link>
        <div className="max-lg:hidden">
          <OpenClipByName layout="header" />
        </div>
        <div className="max-sm:hidden lg:hidden">
          <OpenClipPopover />
        </div>
        <div className="flex items-center gap-1 max-sm:hidden">
          <LanguageMenu />
          <ThemeSwitch />
        </div>
        <div className="max-sm:hidden">
          <NewClipButton />
        </div>
        <div className="flex items-center gap-2 sm:hidden">
          <NewClipButton compact />
          <PhoneMenu />
        </div>
      </div>
    </header>
  );
}

/**
 * The site's pages on its terms (`ClientConfig.legalLinks`), in `LEGAL_LINK_KINDS`' order, each
 * named by its kind; nothing for a site that links none.
 */
function LegalLinks({ className }: { className: string }) {
  const t = useMessages().site.legal;
  const links = clientConfig().legalLinks ?? {};
  const shown = LEGAL_LINK_KINDS.flatMap((kind) => {
    const href = links[kind];
    return href === undefined ? [] : [{ kind, href }];
  });
  if (shown.length === 0) return null;
  return (
    <nav aria-label={t.label} className={`flex items-center gap-3 ${className}`}>
      {shown.map(({ kind, href }, i) => (
        <Fragment key={kind}>
          {i > 0 && (
            <span aria-hidden="true" className="text-border">
              ·
            </span>
          )}
          <a
            href={href}
            className="inline-flex items-center hover:text-foreground pointer-coarse:min-h-11"
          >
            {t[kind]}
          </a>
        </Fragment>
      ))}
    </nav>
  );
}

/**
 * The site's footer: on one line, the site's mark (`logo`, as the header's) and name; its pages on
 * its terms, where it links any, which a phone puts on a line of their own below; Report abuse,
 * where the site names an address; and `release`, the tag of the release its code is at
 * (`RELEASE_TAG`, such as `v0.1.0`).
 */
export function SiteFooter({ release, logo }: { release: string; logo?: ReactNode }) {
  const { abuseEmail } = clientConfig();
  return (
    <footer className="border-t border-border text-xs text-muted-foreground">
      <div className="page-width flex min-h-13 items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-[0.8125rem] font-semibold text-foreground">
          <SiteMark logo={logo} size="size-4.5" />
          {siteName()}
        </span>
        <div className="flex items-center gap-2 sm:gap-3">
          <LegalLinks className="max-sm:hidden" />
          {abuseEmail && <ReportAbuse email={abuseEmail} />}
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem]">
            {release}
          </span>
        </div>
      </div>
      <LegalLinks className="page-width min-h-11 border-t border-border sm:hidden" />
    </footer>
  );
}
