"use client";

import { SegmentedControl as GomSegmentedControl } from "@lynstack/gom-react/segmented-control";
import type { ReactNode } from "react";

export type SegmentedOption<V extends string> = {
  value: V;
  label: string;
  icon?: ReactNode;
  lang?: string;
};

export function SegmentedControl<V extends string>({
  options,
  size = "default",
  ...props
}: {
  label: string;
  labelHidden?: boolean;
  value: V;
  options: readonly SegmentedOption<V>[];
  onValueChange: (value: V) => void;
  size?: "default" | "sm";
}) {
  return (
    <GomSegmentedControl
      {...props}
      size={size === "sm" ? "sm" : "md"}
      variant="muted"
      options={options.map(({ lang, label, ...option }) => ({
        ...option,
        label: lang === undefined ? label : <span lang={lang}>{label}</span>,
      }))}
    />
  );
}
