"use client";

import {
  PasswordInput as UiPasswordInput,
  type PasswordInputProps,
} from "@copypaste/ui/password-input";
import { useMessages } from "#/shared/i18n";

type Unnamed<Props> = Props extends unknown ? Omit<Props, "showLabel" | "hideLabel"> : never;

/** @copypaste/ui's password field, its toggle named in the reader's language. */
export function PasswordInput(props: Unnamed<PasswordInputProps>) {
  const m = useMessages();
  return (
    <UiPasswordInput
      {...props}
      showLabel={m.common.showPassphrase}
      hideLabel={m.common.hidePassphrase}
    />
  );
}
