"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import type { ReactNode } from "react";
import { useMessages } from "#/shared/i18n";
import { reportClientError } from "#/shared/telemetry";
import { Button, CopyButton, ErrorBoundary, StatusScreen } from "#/shared/ui";

function ClipScreenFailedView({ text, retry }: { text: string; retry: () => void }) {
  const m = useMessages();
  const t = m.clip.screens;
  return (
    <StatusScreen
      icon={<AlertIcon />}
      variant="destructive"
      title={t.renderFailed}
      description={text ? t.renderFailedTextKept : t.renderFailedHint}
      actions={
        <>
          {text && (
            <CopyButton label={t.copyMyText} value={text} icon={CopyIcon} variant="default" />
          )}
          <Button variant="secondary" onClick={() => retry()}>
            {m.common.tryAgain}
          </Button>
        </>
      }
    />
  );
}

/**
 * Catches a clip screen that fails to render. The clip's state lives above it, so `text` (the
 * words on screen) can still be copied and the screen can try again without reloading. The
 * error goes to the host's reporter (`reportClientError`).
 */
export function ClipScreenBoundary({ text, children }: { text: string; children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={(retry) => <ClipScreenFailedView text={text} retry={retry} />}
      onError={(error) => reportClientError(error, "clip-screen")}
    >
      {children}
    </ErrorBoundary>
  );
}
