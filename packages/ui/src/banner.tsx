import { cva } from "@lynstack/class-recipe";
import type { ReactNode } from "react";

export const banner = cva({
  base: "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm",
  variants: {
    tone: {
      neutral: "border-border bg-card text-muted-foreground",
      danger: "border-destructive/40",
    },
  },
  defaultVariants: { tone: "neutral" },
});

/** The role a banner takes, which an alert holding a form would read out as one long message. */
function bannerRole(tone: "danger" | undefined, announced: boolean, labelledBy?: string) {
  if (labelledBy) return "region";
  return tone === "danger" && !announced ? "alert" : undefined;
}

/**
 * Inline message above content; `tone="danger"` makes it an alert, unless `announced` says a live
 * region elsewhere already tells screen readers, or `labelledBy` names it as a region of controls.
 */
export function Banner({
  children,
  tone,
  announced = false,
  labelledBy,
}: {
  children: ReactNode;
  tone?: "danger";
  announced?: boolean;
  /** Id of the text that names it, for a banner holding a form. */
  labelledBy?: string;
}) {
  return (
    <div
      role={bannerRole(tone, announced, labelledBy)}
      aria-labelledby={labelledBy}
      className={banner({ tone })}
    >
      {children}
    </div>
  );
}
