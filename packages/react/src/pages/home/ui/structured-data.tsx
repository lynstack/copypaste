"use client";

import { siteName } from "#/shared/config";
import { useLocale, useMessages } from "#/shared/i18n";

/** What a script holding data, not code, is typed as: no browser runs it, whatever the CSP. */
const JSON_LD = "application/ld+json";

/**
 * The home page as search engines read it (schema.org, in JSON-LD): the site as a web app, and its
 * common questions with the answers the page shows, in the page's language. A `<` in the words is
 * escaped, so none can close the script.
 */
export function HomeStructuredData() {
  const m = useMessages();
  const { locale } = useLocale();
  const data = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: siteName(),
      description: m.site.description,
      applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any",
      inLanguage: locale,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: locale,
      mainEntity: m.home.faq.items.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ];
  return (
    <script
      type={JSON_LD}
      // React renders a script's text as given, and never runs it.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replaceAll("<", "\\u003c") }}
    />
  );
}
