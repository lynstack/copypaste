"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { clipTitle } from "#/entities/clip";
import { richText, useMessages } from "#/shared/i18n";
import { Banner, Button } from "#/shared/ui";

/**
 * A strip under the clip's header, to its creator, while the name is short (`open`): anyone who
 * guesses it reads the clip, unless it is encrypted, with a button to the encryption row
 * (`onOpenEncryption`). Shown as the page loads, it is there at once; it slides closed once
 * encryption is on, by a secret link or a passphrase, and open again if it goes off.
 */
export function ShortNameWarning({
  slug,
  open,
  onOpenEncryption,
}: {
  slug: string;
  open: boolean;
  /** Opens the encryption row. */
  onOpenEncryption: () => void;
}) {
  const t = useMessages().clip.editor;
  return (
    <Banner
      tone="warning"
      layout="strip"
      open={open}
      appear={false}
      icon={<AlertIcon />}
      actions={
        <Button size="sm" variant="warning" onClick={onOpenEncryption}>
          {t.encrypt}
        </Button>
      }
    >
      {richText(t.shortName, { name: <code>{clipTitle(slug)}</code> })}
    </Banner>
  );
}
