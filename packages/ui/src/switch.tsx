"use client";

import { Switch as ArkSwitch } from "@ark-ui/react/switch";
import { cva, cx } from "@lynstack/class-recipe";
import { useId, type ReactNode } from "react";

// Styled from React's `checked`, not Ark's data attributes, which v6 renames. The thumb's side
// shows the state as well as the track's color. The root is `relative`, so the visually hidden
// input sits in its row.
export const switchTrack = cva({
  base: "inline-flex h-6 w-10 shrink-0 items-center rounded-full border-2 border-transparent p-0.5 transition-colors",
  variants: { checked: { true: "bg-primary", false: "bg-input" } },
});

export const switchThumb = cva({
  base: "size-4 rounded-full bg-background shadow-sm transition-transform",
  variants: { checked: { true: "translate-x-4", false: "translate-x-0" } },
});

/** An on/off setting: its label and what it does on the left, the switch on the right. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  /** What turning it on does, always shown: touch screens have no tooltip. */
  description?: string;
  className?: string;
}) {
  const descriptionId = useId();
  return (
    <ArkSwitch.Root
      checked={checked}
      onCheckedChange={(details) => onCheckedChange(details.checked)}
      className={cx(
        "relative flex cursor-pointer items-start justify-between gap-3 rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
        className,
      )}
    >
      <span className="flex flex-col gap-0.5">
        <ArkSwitch.Label className="inline-flex items-center gap-1.5 text-sm font-medium">
          {label}
        </ArkSwitch.Label>
        {description && (
          <span id={descriptionId} className="text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      <ArkSwitch.Control className={cx(switchTrack({ checked }), "mt-0.5 pointer-coarse:mt-2.5")}>
        <ArkSwitch.Thumb className={switchThumb({ checked })} />
      </ArkSwitch.Control>
      <ArkSwitch.HiddenInput
        role="switch"
        aria-describedby={description ? descriptionId : undefined}
      />
    </ArkSwitch.Root>
  );
}
