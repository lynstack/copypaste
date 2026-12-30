"use client";

import { MonitorIcon } from "@lynstack/gom-react/icons/monitor";
import { MoonIcon } from "@lynstack/gom-react/icons/moon";
import { SunIcon } from "@lynstack/gom-react/icons/sun";
import { useLayoutEffect, useSyncExternalStore, type ComponentType } from "react";
import { useMessages } from "#/shared/i18n";
import { iconButtonVariants, RadioMenu, SegmentedControl } from "#/shared/ui";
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

/** The theme this browser keeps; the system's while the page renders on the server. */
const useThemeChoice = () =>
  useSyncExternalStore(subscribeTheme, currentThemeChoice, () => "system" as const);

/** Light, dark or the system's theme, kept by this browser: a menu that closes on a choice. */
export function ThemeSwitch() {
  const t = useMessages().theme;
  const choice = useThemeChoice();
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
      triggerClassName={iconButtonVariants()}
      trigger={<Current />}
      value={choice}
      options={options}
      onValueChange={chooseTheme}
    />
  );
}

/** The themes as one row of choices, each with its icon, for the phone's menu sheet. */
export function ThemeChoiceRow() {
  const t = useMessages().theme;
  return (
    <SegmentedControl<ThemeChoice>
      label={t.label}
      value={useThemeChoice()}
      options={THEME_CHOICES.map((option) => {
        const Icon = ICONS[option];
        return { value: option, label: t[option], icon: <Icon /> };
      })}
      onValueChange={chooseTheme}
    />
  );
}
