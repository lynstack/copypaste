"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { useEffect } from "react";
import { pagePath } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import { reportClientError, type ClientErrorSource } from "#/shared/telemetry";
import { Button, buttonVariants, StatusScreen } from "#/shared/ui";

/**
 * What a page that failed to render shows instead (Next.js's `app/copypaste-app/[lang]/error.tsx`),
 * and inside `GlobalErrorPage` when the root layout failed (`source` `root`). Each error it shows
 * goes to the host's reporter (`reportClientError`).
 */
export function ErrorPage({
  error,
  retry,
  source = "page",
}: {
  error: unknown;
  retry: () => void;
  source?: Extract<ClientErrorSource, "page" | "root">;
}) {
  // Reporting leaves the page, which is an effect's to do, once per error shown.
  useEffect(() => reportClientError(error, source), [error, source]);
  const m = useMessages();
  return (
    <StatusScreen
      icon={<AlertIcon />}
      variant="destructive"
      title={m.common.somethingWrong}
      description={m.errorPage.hint}
      actions={
        <>
          <Button onClick={() => retry()}>{m.common.tryAgain}</Button>
          <Link href={pagePath("/")} className={buttonVariants({ variant: "secondary" })}>
            {m.common.createClip}
          </Link>
        </>
      }
    />
  );
}
