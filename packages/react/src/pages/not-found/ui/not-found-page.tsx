"use client";

import { UnlinkIcon } from "@lynstack/gom-react/icons/unlink";
import { clipAddressPath } from "#/entities/clip";
import { pagePath, pageTitle } from "#/shared/config";
import { richText, useMessages } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import { buttonVariants, StatusScreen } from "#/shared/ui";

export function NotFoundPage() {
  const m = useMessages();
  const t = m.notFound;
  return (
    <>
      {/* Only the root not-found file takes metadata; under `[lang]` the page names itself. */}
      <title>{pageTitle(t.title)}</title>
      <StatusScreen
        icon={<UnlinkIcon />}
        title={t.heading}
        description={richText(t.body, {
          example: <code>{pagePath(clipAddressPath(m.common.exampleClipName))}</code>,
        })}
        actions={
          <Link href={pagePath("/")} className={buttonVariants()}>
            {m.common.createClip}
          </Link>
        }
      />
    </>
  );
}
