"use client";

import "@/ui/globals.css";
import { GlobalErrorPage } from "@lynstack/copypaste/next/error";
import config from "@/copypaste.config";
import { documentClassName } from "@/ui/fonts";

export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <GlobalErrorPage
      {...props}
      documentClassName={documentClassName}
      basePath={config.basePath()}
      defaultLocale={config.defaultLocale()}
    />
  );
}
