"use client";

import { NavigationProvider, type Navigation } from "@copypaste/react/shared/navigation";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** Next.js's router and link, for the page's navigation. */
const NEXT_NAVIGATION: Navigation = {
  useRouter,
  Link: ({ href, className, children }) => (
    <NextLink href={href} className={className}>
      {children}
    </NextLink>
  ),
};

/** Gives the page below it Next.js's navigation. */
export function NextNavigation({ children }: { children: ReactNode }) {
  return <NavigationProvider navigation={NEXT_NAVIGATION}>{children}</NavigationProvider>;
}
