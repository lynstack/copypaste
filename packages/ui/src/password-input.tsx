"use client";

import { PasswordField, type PasswordFieldProps } from "@lynstack/gom-react/password-field";

/** `Omit` for each of a union's types, so that the rule between its props stays. */
type Without<Props, Key extends PropertyKey> = Props extends unknown ? Omit<Props, Key> : never;

export type PasswordInputProps = Without<PasswordFieldProps, "labelHidden">;

/** gom's PasswordField, its label read alone: the app shows it as the placeholder. */
export function PasswordInput(props: PasswordInputProps) {
  return <PasswordField {...props} labelHidden />;
}
