"use client";

import { useMessages } from "#/shared/i18n";
import { FlameIcon, Switch } from "#/shared/ui";

/** The burn-after-read switch, with what it does written under it. */
export function BurnToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const t = useMessages().clipCommon.burn;
  return (
    <Switch
      checked={on}
      onCheckedChange={onToggle}
      label={
        <>
          <FlameIcon />
          {t.label}
        </>
      }
      description={t.hint}
      className="pointer-coarse:min-h-11"
    />
  );
}
