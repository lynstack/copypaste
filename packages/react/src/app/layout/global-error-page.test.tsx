import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GlobalErrorPage } from "./global-error-page";

describe("GlobalErrorPage", () => {
  it("replaces the whole document with the error page, its title and the host's classes", () => {
    const html = renderToString(
      <GlobalErrorPage
        error={new Error("layout failed")}
        retry={vi.fn()}
        documentClassName="fonts"
        basePath="/paste"
        defaultLocale="en"
      />,
    );
    expect(html).toMatch(/^<html lang="en" class="fonts">/);
    expect(html).toContain("<title>Something went wrong</title>");
    // The way home below the path the app is mounted under, which the host gives.
    expect(html).toContain('href="/paste"');
    expect(html).toContain(">Try again</button>");
  });

  it("speaks the site's language before it knows the browser's", () => {
    const html = renderToString(
      <GlobalErrorPage
        error={new Error("layout failed")}
        retry={vi.fn()}
        documentClassName="fonts"
        basePath=""
        defaultLocale="vi"
      />,
    );
    expect(html).toMatch(/^<html lang="vi" class="fonts">/);
    expect(html).toContain("<title>Đã xảy ra lỗi</title>");
  });
});
