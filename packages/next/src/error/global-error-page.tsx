"use client";

import { GlobalErrorPage as AppGlobalErrorPage } from "@copypaste/react/app/layout";
import type { ComponentProps } from "react";
import { NextNavigation } from "../layout/next-navigation";

/**
 * Replaces the whole document when the root layout itself fails; `app/global-error.tsx`. Its way
 * home is Next.js's link, which the layout that failed would have given.
 */
export function GlobalErrorPage(props: ComponentProps<typeof AppGlobalErrorPage>) {
  return (
    <NextNavigation>
      <AppGlobalErrorPage {...props} />
    </NextNavigation>
  );
}
