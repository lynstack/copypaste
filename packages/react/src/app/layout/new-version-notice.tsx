"use client";

import { XIcon } from "@lynstack/gom-react/icons/x";
import { useState } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, IconButton, useAnnouncement } from "#/shared/ui";
import { useNewVersion } from "./new-version";

/**
 * Offers a reload once the site is deployed again. Never reloads by itself: the page may hold
 * text not yet saved, and a reload asks before leaving them.
 */
export function NewVersionNotice({ version }: { version: string | null }) {
  const m = useMessages();
  const outdated = useNewVersion(version);
  const [dismissed, setDismissed] = useState(false);
  const shown = outdated && !dismissed;
  // Read wherever focus is, a modal sheet open over the page or not.
  useAnnouncement(shown ? m.site.newVersion.available : "");

  return (
    shown && (
      <div className="border-b border-border bg-card">
        <div className="page-width flex items-center gap-3 py-2 text-sm">
          <p className="flex-1 text-pretty">{m.site.newVersion.available}</p>
          <Button size="sm" onClick={() => window.location.reload()}>
            {m.site.newVersion.reload}
          </Button>
          <IconButton
            size="xs"
            label={m.common.dismiss}
            className="-mr-2"
            onClick={() => setDismissed(true)}
          >
            <XIcon className="size-3.5" />
          </IconButton>
        </div>
      </div>
    )
  );
}
