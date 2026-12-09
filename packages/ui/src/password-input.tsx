"use client";

import { cx } from "@lynstack/class-recipe";
import { useState, type ComponentPropsWithoutRef, type Ref } from "react";
import { EyeIcon, EyeOffIcon } from "./icons.tsx";
import { inputVariants } from "./input.ts";

/**
 * Password field with a toggle that shows it, so a typo can be seen: the toggle says `showLabel`
 * while it is hidden and `hideLabel` while it is shown. Hidden at first and toggled by itself,
 * unless its owner holds whether it shows (`visible`, with `onVisibleChange`), to show a password
 * it filled in for the person.
 */
export function PasswordInput({
  ref,
  className,
  showLabel,
  hideLabel,
  visible: heldVisible,
  onVisibleChange,
  ...props
}: Omit<ComponentPropsWithoutRef<"input">, "type"> & {
  ref?: Ref<HTMLInputElement>;
  showLabel: string;
  hideLabel: string;
  /** Whether the password shows, when its owner holds that; the toggle then only asks. */
  visible?: boolean;
  /** The toggle was pressed, asking for `visible`. */
  onVisibleChange?: (visible: boolean) => void;
}) {
  const [ownVisible, setOwnVisible] = useState(false);
  const visible = heldVisible ?? ownVisible;
  return (
    <div className={cx("relative", className)}>
      <input
        ref={ref}
        {...props}
        type={visible ? "text" : "password"}
        // Edge adds its own reveal button to a password field, beside ours.
        className={cx(inputVariants({ trailing: true }), "[&::-ms-reveal]:hidden")}
      />
      <button
        type="button"
        className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground pointer-coarse:w-11"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        onClick={() => {
          setOwnVisible(!visible);
          onVisibleChange?.(!visible);
        }}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}
