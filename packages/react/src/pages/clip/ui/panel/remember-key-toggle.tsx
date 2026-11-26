"use client";

import { useMessages } from "#/shared/i18n";
import { Switch } from "#/shared/ui";

/** Whether this device keeps the clip's key, with what that allows written under it. */
export function RememberKeyToggle({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useMessages().clip.remember;
  return (
    <Switch
      checked={on}
      onCheckedChange={onChange}
      label={t.label}
      description={t.hint}
      className="pointer-coarse:min-h-11"
    />
  );
}
