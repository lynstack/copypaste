"use client";

import { RadioGroup } from "@ark-ui/react/radio-group";
import { cva } from "@lynstack/class-recipe";
import type { ReactNode } from "react";
import { PRESSABLE } from "./button.tsx";

/**
 * One choice of a `SegmentedControl`: its value, its words, an icon before them, and their
 * language if not the page's.
 */
export type SegmentedOption<V extends string> = {
  value: V;
  label: string;
  icon?: ReactNode;
  lang?: string;
};

// Ark (zag) makes it one radio group: Tab reaches the chosen choice, the arrow keys move it.
// The chosen one is its state's attribute, selected with its scope and part, as Ark v6 keeps them.
export const segmentedItem = cva({
  base: `flex min-w-0 flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-md whitespace-nowrap text-muted-foreground ${PRESSABLE} [&[data-scope=radio-group][data-part=item][data-state=checked]]:bg-card [&[data-scope=radio-group][data-part=item][data-state=checked]]:font-semibold [&[data-scope=radio-group][data-part=item][data-state=checked]]:text-foreground [&[data-scope=radio-group][data-part=item][data-state=checked]]:shadow-sm [&[data-scope=radio-group][data-part=item][data-focus-visible]]:outline-2 [&[data-scope=radio-group][data-part=item][data-focus-visible]]:outline-ring`,
  variants: {
    size: {
      default: "min-h-10 px-1.5 text-sm pointer-coarse:min-h-11",
      // A toolbar's height, for a choice that sits among its buttons.
      sm: "min-h-7 px-2.5 text-xs",
    },
  },
});

export const segmentedTrack = cva({
  base: "flex rounded-lg bg-muted",
  variants: { size: { default: "gap-1 p-1", sm: "gap-0.5 p-0.5" } },
});

export const segmentedLabel = cva({
  variants: {
    hidden: {
      true: "sr-only",
      false: "text-xs font-semibold tracking-wide text-muted-foreground uppercase",
    },
  },
});

/**
 * A row of joined choices, one of them `value`, sharing the row by the length of their words, on
 * one line (cut short only where a choice can't fit): for a few short choices, each applying at
 * once (a language, a theme, how to encrypt). Its `label` shows above it and names it.
 */
export function SegmentedControl<V extends string>({
  label,
  value,
  options,
  onValueChange,
  labelHidden = false,
  size = "default",
}: {
  label: string;
  /** The label names it for screen readers only, where a title above says the same. */
  labelHidden?: boolean;
  value: V;
  options: readonly SegmentedOption<V>[];
  onValueChange: (value: V) => void;
  /** `sm`: as tall as a toolbar's buttons, its words smaller, for a choice among them. */
  size?: "default" | "sm";
}) {
  return (
    <RadioGroup.Root
      value={value}
      // A value Ark gives is one of `options`', each item's value being its option's.
      onValueChange={(details) => onValueChange(details.value as V)}
      className="flex flex-col gap-1.5"
    >
      <RadioGroup.Label className={segmentedLabel({ hidden: labelHidden })}>
        {label}
      </RadioGroup.Label>
      <div className={segmentedTrack({ size })}>
        {options.map((option) => (
          <RadioGroup.Item
            key={option.value}
            value={option.value}
            className={segmentedItem({ size })}
          >
            {option.icon}
            <RadioGroup.ItemText lang={option.lang} className="truncate">
              {option.label}
            </RadioGroup.ItemText>
            <RadioGroup.ItemHiddenInput />
          </RadioGroup.Item>
        ))}
      </div>
    </RadioGroup.Root>
  );
}
