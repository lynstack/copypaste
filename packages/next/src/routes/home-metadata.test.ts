import { shellConfig } from "@copypaste/host/testing";
import { MESSAGES } from "@copypaste/react/shared/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHomeMetadata } from "./home-metadata";

const language = vi.hoisted(() => ({ current: "en" }));
vi.mock("next/root-params", () => ({ lang: async () => language.current }));

afterEach(() => {
  language.current = "en";
});

const generateMetadata = createHomeMetadata(shellConfig());

describe("home page metadata", () => {
  it("gives each language its own address and names every other one", async () => {
    const languages = { en: "/", vi: "/?lang=vi", "x-default": "/" };
    expect((await generateMetadata()).alternates).toEqual({ canonical: "/", languages });
    language.current = "vi";
    expect((await generateMetadata()).alternates).toEqual({ canonical: "/?lang=vi", languages });
  });

  it("puts the site's language at the root, and names it the default", async () => {
    const vietnamese = createHomeMetadata(shellConfig({ client: { defaultLocale: "vi" } }));
    const languages = { en: "/?lang=en", vi: "/", "x-default": "/" };
    expect((await vietnamese()).alternates).toEqual({ canonical: "/?lang=en", languages });
    language.current = "vi";
    expect((await vietnamese()).alternates).toEqual({ canonical: "/", languages });
  });

  it("names the home page below the path the app is mounted under", async () => {
    const mounted = createHomeMetadata(shellConfig({ client: { basePath: "/paste" } }));
    language.current = "vi";
    expect((await mounted()).alternates).toEqual({
      canonical: "/paste?lang=vi",
      languages: { en: "/paste", vi: "/paste?lang=vi", "x-default": "/paste" },
    });
  });

  it("leaves the title to the page, which follows a switch of language", async () => {
    expect((await generateMetadata()).title).toBeNull();
  });

  it("previews a link to it in its language, with the site's name, title and description", async () => {
    language.current = "vi";
    const { openGraph, twitter } = await generateMetadata();
    expect(openGraph).toEqual({
      type: "website",
      siteName: "CopyPaste",
      title: MESSAGES.vi.site.title("CopyPaste", false),
      description: MESSAGES.vi.site.description,
      url: "/?lang=vi",
      locale: "vi_VN",
      alternateLocale: ["en_US"],
    });
    expect(twitter).toEqual({
      card: "summary",
      title: MESSAGES.vi.site.title("CopyPaste", false),
      description: MESSAGES.vi.site.description,
    });
  });

  it("previews a link to it by the name the site sets", async () => {
    const named = createHomeMetadata(shellConfig({ client: { siteName: "Acme Paste" } }));
    const { openGraph, twitter } = await named();
    const title = MESSAGES.en.site.title("Acme Paste", false);
    expect(openGraph).toMatchObject({ siteName: "Acme Paste", title });
    expect(twitter).toMatchObject({ title });
  });
});
