"use client";

import { useState } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, XIcon } from "#/shared/ui";
import { useNewVersion } from "./new-version";

/**
 * Offers a reload once the site is deployed again. Never reloads by itself: the page may hold
 * words not yet saved, and a reload asks before leaving them.
 */
export function NewVersionNotice({ version }: { version: string | null }) {
  const m = useMessages();
  const outdated = useNewVersion(version);
  const [dismissed, setDismissed] = useState(false);
  const shown = outdated && !dismissed;

  // The live region stays mounted: screen readers may skip one inserted along with its text.
  return (
    <div role="status">
      {shown && (
        <div className="border-b border-border bg-card">
          <div className="page-width flex items-center gap-3 py-2 text-sm">
            <p className="flex-1 text-pretty">{m.site.newVersion.available}</p>
            <Button size="sm" onClick={() => window.location.reload()}>
              {m.site.newVersion.reload}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className="-mr-2"
              onClick={() => setDismissed(true)}
              aria-label={m.common.dismiss}
            >
              <XIcon />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
