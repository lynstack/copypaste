"use client";

import { HelpIcon } from "@lynstack/gom-react/icons/help";
import { useMessages } from "#/shared/i18n";
import { iconButtonVariants, Popover, Switch } from "#/shared/ui";

/**
 * Whether this device keeps the clip's key, with what that allows written under it, and the rest
 * of what it means behind a "?" that opens on a click or a tap, as touch screens have no hover.
 */
export function RememberKeyToggle({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useMessages().clip.remember;
  return (
    <div className="flex items-start gap-1">
      <Switch
        checked={on}
        onCheckedChange={onChange}
        label={t.label}
        description={t.hint}
        className="flex-1 pointer-coarse:min-h-11"
      />
      <Popover
        label={t.label}
        trigger={<HelpIcon className="size-3.5" />}
        triggerLabel={t.more}
        triggerClassName={iconButtonVariants({ size: "xs" })}
        align="end"
        className="w-64"
      >
        <p className="p-1.5">{t.details}</p>
      </Popover>
    </div>
  );
}
