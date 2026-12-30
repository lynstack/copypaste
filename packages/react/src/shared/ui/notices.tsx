"use client";

import { Notices as UiNotices, type Notice as UiNotice } from "@copypaste/ui/notices";
import type { ComponentProps } from "react";
import { useMessages, useSay, type Message } from "#/shared/i18n";

/** A notice whose words come from the catalogs, said when shown in the reader's language. */
export type Notice = Omit<UiNotice, "text"> & { text: Message };

/** @copypaste/ui's notices, each said and closed in the reader's language. */
export function Notices({
  notices,
  ...props
}: Pick<ComponentProps<typeof UiNotices>, "onShown" | "raised"> & { notices: Notice[] }) {
  const m = useMessages();
  const say = useSay();
  return (
    <UiNotices
      {...props}
      notices={notices.map((notice) => ({ ...notice, text: say(notice.text) }))}
      label={m.common.notices}
      closeLabel={m.common.dismiss}
      clearLabel={m.common.dismissAll}
    />
  );
}
