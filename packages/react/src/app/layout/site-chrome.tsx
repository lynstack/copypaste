"use client";

import { useState, type MouseEvent } from "react";
import { ThemeChoiceRow, ThemeSwitch } from "#/app/theme";
import { OpenClipByName } from "#/entities/clip";
import { clientConfig, pagePath, SITE_NAME } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { requestNewClip } from "#/shared/lib";
import { Link, useRouter } from "#/shared/navigation";
import {
  buttonVariants,
  Logo,
  MenuIcon,
  PlusIcon,
  Popover,
  SearchIcon,
  Sheet,
  useSheet,
} from "#/shared/ui";
import { LanguageChoiceRow, LanguageMenu } from "./language-switch";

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
      className={buttonVariants({
        size: compact ? "icon" : "default",
        className: "whitespace-nowrap",
      })}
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
      triggerClassName={buttonVariants({ variant: "ghost", size: "icon" })}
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
        className={buttonVariants({ variant: "secondary", size: "icon" })}
      >
        <MenuIcon />
      </button>
      <Sheet value={sheet} title={m.site.menu} closeLabel={m.common.close}>
        <div className="flex flex-col gap-5 px-4 pt-2">
          <OpenClipByName layout="stacked" onOpened={() => sheet.setOpen(false)} />
          <LanguageChoiceRow />
          <ThemeChoiceRow />
        </div>
      </Sheet>
    </>
  );
}

/**
 * The site's header: home by its name; opening a clip by name (a field from `lg`, a popover's
 * from `sm`, the menu's below); the language and the theme (in the menu below `sm`); New clip.
 * Every control is one height, and what each opens floats over the page.
 */
export function SiteHeader() {
  return (
    <header className="border-b border-border">
      <div className="page-width flex h-14 items-center gap-2">
        <Link
          href={pagePath("/")}
          className="mr-auto flex items-center gap-2 font-semibold tracking-tight pointer-coarse:min-h-11"
        >
          <Logo className="size-7" />
          {SITE_NAME}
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
 * The site's footer: how clips go, where to report abuse when the site names an address, and
 * `release`, the tag of the release its code is at (`RELEASE_TAG`, such as `v0.1.0`).
 */
export function SiteFooter({ release }: { release: string }) {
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
      <p className="mt-1">{release}</p>
    </footer>
  );
}
