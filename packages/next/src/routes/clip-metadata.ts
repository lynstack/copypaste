import { pageTitle } from "@copypaste/react/shared/config";
import { MESSAGES } from "@copypaste/react/shared/i18n";
import type { Metadata } from "next";
import { currentLocale } from "./current-locale";

/**
 * A clip page's metadata, in the page's language: generic and unindexed, as the clip loads
 * client-side, so link-preview bots never burn it.
 */
export async function generateClipMetadata(): Promise<Metadata> {
  return {
    title: pageTitle(MESSAGES[await currentLocale()].clip.title),
    robots: { index: false, follow: false },
  };
}
