import { Geist_Mono, Inter } from "next/font/google";

// The interface speaks Vietnamese too: preload its glyphs, so accented text doesn't swap fonts.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "vietnamese"],
});

/** The `<html>` classes every document needs: fonts and base rendering. */
export const documentClassName = `${inter.variable} ${geistMono.variable} h-full antialiased`;
