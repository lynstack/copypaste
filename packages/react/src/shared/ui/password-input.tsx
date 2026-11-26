"use client";

import { PasswordInput as UiPasswordInput } from "@copypaste/ui/password-input";
import type { ComponentProps } from "react";
import { useMessages } from "#/shared/i18n";

/** @copypaste/ui's password field, its toggle named in the reader's language. */
export function PasswordInput(
  props: Omit<ComponentProps<typeof UiPasswordInput>, "showLabel" | "hideLabel">,
) {
  const m = useMessages();
  return (
    <UiPasswordInput
      {...props}
      showLabel={m.common.showPassphrase}
      hideLabel={m.common.hidePassphrase}
    />
  );
}
