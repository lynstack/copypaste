// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider, MESSAGES, type Locale } from "#/shared/i18n";
import { ReportAbuse } from "./report-abuse";

const EMAIL = "abuse@example.org";

const renderReport = (locale: Locale = "en") =>
  render(
    <LocaleProvider locale={locale}>
      <ReportAbuse email={EMAIL} />
    </LocaleProvider>,
  );

/** Report abuse's buttons: the popover's, shown from `sm`, then the sheet's, shown below. */
const buttons = (locale: Locale = "en") => {
  const [popover, sheet] = screen.getAllByRole("button", {
    name: MESSAGES[locale].site.reportAbuse.button,
  });
  return { popover: defined(popover), sheet: defined(sheet) };
};

/** What the panel shows, wherever it opened. */
function expectReportPanel(panel: HTMLElement, locale: Locale, subject: string) {
  const t = MESSAGES[locale].site.reportAbuse;
  within(panel).getByText(t.how);
  within(panel).getByText(EMAIL);
  within(panel).getByRole("button", { name: t.copy });
  expect(within(panel).getByRole("link", { name: t.openMail }).getAttribute("href")).toBe(
    `mailto:${EMAIL}?subject=${subject}`,
  );
}

describe("Report abuse", () => {
  it.each([
    ["en", "Abuse%20report"],
    ["vi", "B%C3%A1o%20l%E1%BA%A1m%20d%E1%BB%A5ng"],
  ] as const)(
    "shows, in %s, how to report, the address and a mail to it, over the button",
    async (locale, subject) => {
      const user = userEvent.setup();
      renderReport(locale);
      await user.click(buttons(locale).popover);
      const panel = screen.getByRole("dialog", { name: MESSAGES[locale].site.reportAbuse.title });
      expectReportPanel(panel, locale, subject);
    },
  );

  it("shows the same in a sheet on a phone, which Close shuts", async () => {
    const user = userEvent.setup();
    renderReport();
    await user.click(buttons().sheet);
    const sheet = screen.getByRole("dialog", { name: MESSAGES.en.site.reportAbuse.title });
    expectReportPanel(sheet, "en", "Abuse%20report");
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("copies the address", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderReport();
    await user.click(buttons().popover);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(EMAIL);
    screen.getByRole("button", { name: "Copied" });
  });

  it("names no clip in the mail, though the page's address holds a secret link's key", async () => {
    const user = userEvent.setup();
    window.location.hash = "#my-clip.k1secret";
    try {
      renderReport();
      await user.click(buttons().popover);
      const href = screen.getByRole("link", { name: "Open your mail app" }).getAttribute("href");
      expect(href).toBe(`mailto:${EMAIL}?subject=Abuse%20report`);
    } finally {
      window.location.hash = "";
    }
  });
});
