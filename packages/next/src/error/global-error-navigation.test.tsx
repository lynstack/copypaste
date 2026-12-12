import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { GlobalErrorPage } from "./global-error-page";

// Next.js's link, marked: rendered, it is the same anchor as the browser's.
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-next-link>
      {children}
    </a>
  ),
}));

it("leads home by Next.js's link, as the layout that failed would have", () => {
  const html = renderToString(
    <GlobalErrorPage
      error={new Error("layout failed")}
      retry={vi.fn()}
      documentClassName=""
      basePath=""
      defaultLocale="en"
    />,
  );
  expect(html).toContain('<a href="/" data-next-link="true">Create a clip</a>');
});
