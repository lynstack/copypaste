"use client";

import { clipTitle } from "#/entities/clip";
import { richText, useMessages } from "#/shared/i18n";
import { AlertIcon, Banner, Button } from "#/shared/ui";

/**
 * A strip under the clip's header, to its creator, while the name is short (`open`): anyone who
 * guesses it reads the clip, unless Secret link is on, with a button to the encryption row, where
 * it is (`onTurnOn`). Shown as the page loads, it is there at once; it slides closed once Secret
 * link is on, and open again if it goes off.
 */
export function ShortNameWarning({
  slug,
  open,
  onTurnOn,
}: {
  slug: string;
  open: boolean;
  /** Opens the encryption row. */
  onTurnOn: () => void;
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
        <Button variant="warning" size="chip" shape="pill" onClick={onTurnOn}>
          {t.turnOnSecretLink}
        </Button>
      }
    >
      {richText(t.shortName, { name: <code>{clipTitle(slug)}</code> })}
    </Banner>
  );
}
