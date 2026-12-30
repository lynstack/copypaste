"use client";

import {
  CopyButton as UiCopyButton,
  CopySplitButton as UiCopySplitButton,
} from "@copypaste/ui/copy-button";
import type { ComponentProps } from "react";
import { useMessages } from "#/shared/i18n";

/** @copypaste/ui's copy button, saying whether it copied in the reader's language. */
export function CopyButton(
  props: Omit<ComponentProps<typeof UiCopyButton>, "copiedLabel" | "failedLabel">,
) {
  const m = useMessages();
  return (
    <UiCopyButton {...props} copiedLabel={m.common.copied} failedLabel={m.common.copyFailed} />
  );
}

/** The same, joined to a button that opens more. */
export function CopySplitButton(
  props: Omit<ComponentProps<typeof UiCopySplitButton>, "copiedLabel" | "failedLabel">,
) {
  const m = useMessages();
  return (
    <UiCopySplitButton {...props} copiedLabel={m.common.copied} failedLabel={m.common.copyFailed} />
  );
}
