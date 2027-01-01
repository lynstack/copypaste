// @vitest-environment jsdom
import { NO_FILES } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { forgetPickedLocale, LocaleProvider, MESSAGES, useLocale } from "#/shared/i18n";
import type * as SharedRealtime from "#/shared/realtime";
import { HomePage } from "./home-page";

/** Whether the site's settings name a realtime driver, as the page reads them in the browser. */
let runsLiveSync = false;
vi.mock("#/shared/realtime", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedRealtime>()),
  hostRunsLiveSync: () => runsLiveSync,
}));

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);

afterEach(() => {
  runsLiveSync = false;
  cleanup();
  forgetPickedLocale();
});

describe("HomePage", () => {
  it("speaks of no files, in its words and the tab's name, until the site says it takes them", async () => {
    const { container } = render(
      <LocaleProvider locale="en">
        <HomePage />
      </LocaleProvider>,
    );
    // Before the limits came, as the prerendered page.
    expect(container.textContent).toContain("Move text between devices");
    expect(container.textContent).toContain("Type or paste text.");
    expect(document.title).toBe("CopyPaste: online clipboard to share text between devices");
    await waitFor(() =>
      expect(container.textContent).toContain("Move text, screenshots and files"),
    );
    expect(container.textContent).toContain("or drop in files and screenshots");
    expect(document.title).toBe(
      "CopyPaste: online clipboard to share text and files between devices",
    );
  });

  it("keeps speaking of no files on a site that takes none", async () => {
    const noFiles = { ...TEST_SITE_LIMITS, maxFiles: NO_FILES };
    const asked = vi.spyOn(api, "siteSettings").mockResolvedValue({ limits: noFiles });
    const { container } = render(
      <LocaleProvider locale="en">
        <HomePage />
      </LocaleProvider>,
    );
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await screen.findByText("Tip: press Ctrl/⌘ + Enter.");
    expect(container.textContent).not.toMatch(/files|screenshot/);
    expect(document.title).toBe("CopyPaste: online clipboard to share text between devices");
  });

  it("names the tab in the language picked, without a reload", () => {
    let pick: ((locale: "en" | "vi") => void) | undefined;
    function Picker() {
      pick = useLocale().setLocale;
      return null;
    }
    render(
      <LocaleProvider locale="en">
        <Picker />
        <HomePage />
      </LocaleProvider>,
    );
    expect(document.title).toBe(MESSAGES.en.site.title("CopyPaste", false));

    act(() => pick?.("vi"));
    expect(document.title).toBe("CopyPaste: clipboard online, chia sẻ văn bản giữa các thiết bị");
  });

  it.each([
    [false, "Open the link on the other device to see it", null],
    [true, "Every open device stays in sync", "Live sync"],
  ])(
    "promises live sync only on a site that runs it (runs: %s)",
    async (runs, lastStep, liveSyncCard) => {
      runsLiveSync = runs;
      const { container } = render(
        <LocaleProvider locale="en">
          <HomePage />
        </LocaleProvider>,
      );
      expect(container.textContent).toContain(lastStep);
      const features = within(screen.getByRole("region", { name: "Features" }));
      const cards = features.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      await waitFor(() => expect(cards.length).toBeGreaterThan(0));
      expect(cards.includes("Live sync")).toBe(liveSyncCard !== null);
    },
  );

  it("lists what a site that takes files offers last, after what every site does", async () => {
    runsLiveSync = true;
    render(
      <LocaleProvider locale="en">
        <HomePage />
      </LocaleProvider>,
    );
    const features = within(screen.getByRole("region", { name: "Features" }));
    await waitFor(() =>
      expect(features.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
        "End-to-end encryption",
        "Burn after reading",
        "Expires on its own",
        "Read-only and send-only links",
        "Live sync",
        "Files and screenshots",
      ]),
    );
  });

  it("answers its common questions under headings that open them, each in the page while closed", () => {
    render(
      <LocaleProvider locale="vi">
        <HomePage />
      </LocaleProvider>,
    );
    const faq = within(screen.getByRole("region", { name: "Câu hỏi thường gặp" }));
    const questions = faq.getAllByRole("heading", { level: 3 });
    expect(questions).toHaveLength(MESSAGES.vi.home.faq.items.length);
    for (const { question, answer } of MESSAGES.vi.home.faq.items) {
      const line = faq.getByRole("button", { name: question });
      expect(line.getAttribute("aria-expanded")).toBe("false");
      faq.getByText(answer);
    }
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([
      "Clipboard online: dán ở đây, mở ở bất kỳ đâu",
    ]);
  });

  it("names the tab and the web app search engines read by the name the site sets", () => {
    setClientConfig({ basePath: "", siteName: "Acme Paste" });
    const { container } = render(
      <LocaleProvider locale="en">
        <HomePage />
      </LocaleProvider>,
    );
    expect(document.title).toBe(MESSAGES.en.site.title("Acme Paste", false));
    const script = container.querySelector('script[type="application/ld+json"]');
    const [app] = JSON.parse(script?.textContent ?? "[]") as [{ name: string }];
    expect(app.name).toBe("Acme Paste");
  });

  it("tells search engines its common questions as the page shows them, in its language", () => {
    const { container } = render(
      <LocaleProvider locale="vi">
        <HomePage />
      </LocaleProvider>,
    );
    const script = container.querySelector('script[type="application/ld+json"]');
    const [app, faq] = JSON.parse(script?.textContent ?? "[]") as [
      { "@type": string; name: string; inLanguage: string },
      { "@type": string; mainEntity: { name: string; acceptedAnswer: { text: string } }[] },
    ];
    expect([app["@type"], app.name, app.inLanguage]).toEqual(["WebApplication", "CopyPaste", "vi"]);
    expect(faq["@type"]).toBe("FAQPage");
    expect(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(
      MESSAGES.vi.home.faq.items.map((item) => [item.question, item.answer]),
    );
  });
});
