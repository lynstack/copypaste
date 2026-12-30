import { Be_Vietnam_Pro } from "next/font/google";

// The interface speaks Vietnamese too: preload its glyphs, so accented text doesn't swap fonts.
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-be-vietnam-pro",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
});

/** The `<html>` classes every document needs: the font and base rendering. */
export const documentClassName = `${beVietnamPro.variable} h-full antialiased`;
