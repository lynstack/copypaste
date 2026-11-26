"use client";

import { useLayoutEffect, useSyncExternalStore, type ComponentType } from "react";
import { useMessages } from "#/shared/i18n";
import { buttonVariants, MonitorIcon, MoonIcon, RadioMenu, SunIcon } from "#/shared/ui";
import {
  applyTheme,
  chooseTheme,
  currentThemeChoice,
  subscribeTheme,
  THEME_CHOICES,
  THEME_SCRIPT,
  type ThemeChoice,
} from "./theme";

const ICONS: Record<ThemeChoice, ComponentType> = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
};

/**
 * Applies the theme to the document: before the first paint by an inline script (inert on the
 * client, as React never runs scripts it renders), then on each change of the choice or the
 * system theme. Every document that renders `<html>` renders it once.
 */
export function DocumentTheme() {
  // Also on mount: React resets `<html>` when it mounts one again (development's remount, the
  // global error page), dropping the class the script set.
  useLayoutEffect(() => {
    applyTheme();
    return subscribeTheme(applyTheme);
  }, []);
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
    />
  );
}

/** Light, dark or the system's theme, kept by this browser: a menu that closes on a choice. */
export function ThemeSwitch() {
  const t = useMessages().theme;
  const choice = useSyncExternalStore(subscribeTheme, currentThemeChoice, () => "system" as const);
  const Current = ICONS[choice];
  const options = THEME_CHOICES.map((option) => {
    const Icon = ICONS[option];
    return { value: option, label: t[option], icon: <Icon /> };
  });
  return (
    <RadioMenu
      align="end"
      className="w-48"
      label={t.label}
      triggerLabel={t.button(t[choice])}
      triggerClassName={buttonVariants({ variant: "ghost", size: "icon" })}
      trigger={<Current />}
      value={choice}
      options={options}
      onValueChange={chooseTheme}
    />
  );
}
