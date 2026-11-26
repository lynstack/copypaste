import { cva, cx, type VariantsOf } from "@lynstack/class-recipe";
import type { ReactNode } from "react";

export const avatar = cva({
  base: "grid place-items-center rounded-full bg-card font-semibold text-card-foreground uppercase",
  variants: {
    color: {
      1: "border-identity-1",
      2: "border-identity-2",
      3: "border-identity-3",
      4: "border-identity-4",
      5: "border-identity-5",
    },
    size: { sm: "size-5 border text-[0.625rem]/none", md: "size-7 border-2 text-xs/none" },
  },
  defaultVariants: { size: "md" },
});

export type AvatarColor = NonNullable<VariantsOf<typeof avatar>["color"]>;
export const AVATAR_COLORS = avatar.variantOptions.color.map(Number) as AvatarColor[];

/**
 * A round mark for someone, ringed in an identity color. Decorative: the name it stands for
 * is always written beside it or in its button's label.
 */
export function Avatar({
  initial,
  color,
  size,
  mark,
  className,
}: {
  initial: string;
  color: AvatarColor;
  size?: VariantsOf<typeof avatar>["size"];
  /** A small sign on its lower edge, such as a typing bubble. */
  mark?: ReactNode;
  className?: string;
}) {
  return (
    <span aria-hidden className={cx("relative inline-grid shrink-0", className)}>
      <span className={avatar({ color, size })}>{initial}</span>
      {mark && <span className="absolute -right-1 -bottom-1">{mark}</span>}
    </span>
  );
}

/** Three dots in a bubble, pulsing: someone is typing. */
export function TypingMark() {
  return (
    <span className="flex h-2.5 items-center gap-px rounded-full bg-primary px-0.5">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-1 animate-pulse rounded-full bg-primary-foreground"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}
