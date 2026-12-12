// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { LocaleProvider } from "#/shared/i18n";
import { answerNewClip } from "#/shared/lib";
import { useRouter } from "#/shared/navigation";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { stubLightSystemTheme } from "../../../test/system-theme";

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../test/navigation-double")).navigationDouble(importOriginal),
);

beforeEach(stubLightSystemTheme);

let stopAnswering: (() => void) | null = null;
afterEach(() => stopAnswering?.());

const renderHeader = () =>
  render(
    <LocaleProvider locale="en">
      <SiteHeader />
    </LocaleProvider>,
  );
/** New clip, as a wide screen shows it, and as a phone's. */
const newClipLinks = () => screen.getAllByRole("link", { name: "New clip" });

describe("the site's header and footer", () => {
  it("lead home by the site's name and by a new clip, beside the language and theme", () => {
    render(
      <LocaleProvider locale="en">
        <SiteHeader />
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    const home = screen.getByRole("link", { name: "CopyPaste" });
    expect(home.getAttribute("href")).toBe("/");
    // The app's own mark, before the name.
    expect(home.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 32 32");
    expect(newClipLinks().map((link) => link.getAttribute("href"))).toEqual(["/", "/"]);
    screen.getByRole("button", { name: "EN · Language: English" });
    screen.getByRole("button", { name: /^Theme: / });
    screen.getByRole("textbox", { name: "Open a clip by name" });
    screen.getByRole("button", { name: "Open a clip by name" });
    screen.getByRole("button", { name: "Menu" });
    // No address set: nowhere to report abuse is shown.
    expect(screen.queryByRole("button", { name: /abuse/i })).toBeNull();
  });

  it("ends the footer, one line, with the site's name and the release it is given", () => {
    render(
      <LocaleProvider locale="vi">
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("contentinfo").textContent).toBe("CopyPastev1.2.3");
  });

  it.each([
    ["en", "Legal", ["Privacy", "Terms"]],
    ["vi", "Pháp lý", ["Quyền riêng tư", "Điều khoản"]],
  ] as const)(
    "links, in %s, to the site's pages on its terms: in the line from sm, on a line below it",
    (locale, label, words) => {
      setClientConfig({
        basePath: "",
        legalLinks: { terms: "https://example.org/terms", privacy: "/privacy" },
      });
      render(
        <LocaleProvider locale={locale}>
          <SiteFooter release="v1.2.3" />
        </LocaleProvider>,
      );
      const navs = screen.getAllByRole("navigation", { name: label });
      expect(navs.map((nav) => nav.className.includes("max-sm:hidden"))).toEqual([true, false]);
      expect(navs[1]?.className).toContain("sm:hidden");
      for (const nav of navs) {
        const links = within(nav).getAllByRole("link");
        expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
          [words[0], "/privacy"],
          [words[1], "https://example.org/terms"],
        ]);
        expect(nav.textContent).toBe(`${words[0]}·${words[1]}`);
      }
    },
  );

  it("links only to the pages the site has, and to none for a site that has none", () => {
    setClientConfig({ basePath: "", legalLinks: { terms: "/terms" } });
    const { unmount } = render(
      <LocaleProvider locale="en">
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    for (const nav of screen.getAllByRole("navigation", { name: "Legal" })) {
      expect(nav.textContent).toBe("Terms");
    }
    unmount();
    setClientConfig({ basePath: "", legalLinks: {} });
    render(
      <LocaleProvider locale="en">
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    expect(screen.queryByRole("navigation", { name: "Legal" })).toBeNull();
    expect(screen.getByRole("contentinfo").textContent).toBe("CopyPastev1.2.3");
  });

  it("show the site's own mark before its name, hidden from screen readers", () => {
    const mark = <svg data-testid="mark" />;
    render(
      <LocaleProvider locale="en">
        <SiteHeader logo={mark} />
        <SiteFooter release="v1.2.3" logo={mark} />
      </LocaleProvider>,
    );
    const marks = screen.getAllByTestId("mark");
    expect(marks).toHaveLength(2);
    const frames = marks.map((m) => m.parentElement);
    expect(frames.map((f) => f?.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
    expect(frames.map((f) => f?.className.match(/\bsize-[\d.]+\b/)?.[0])).toEqual([
      "size-7",
      "size-4.5",
    ]);
    // The app's own mark is gone: no other svg sits before the name.
    expect(screen.getByRole("link", { name: "CopyPaste" }).querySelectorAll("svg")).toHaveLength(1);
  });

  it("show the name the site sets, in the header and the footer", () => {
    setClientConfig({ basePath: "", siteName: "Acme Paste" });
    render(
      <LocaleProvider locale="en">
        <SiteHeader />
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("link", { name: "Acme Paste" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("contentinfo").textContent).toBe("Acme Pastev1.2.3");
  });

  it.each([
    ["en", "Report abuse"],
    ["vi", "Báo lạm dụng"],
  ] as const)("offers, in %s, to report abuse once the site names an address", (locale, words) => {
    setClientConfig({ basePath: "", abuseEmail: "abuse@example.org" });
    render(
      <LocaleProvider locale={locale}>
        <SiteFooter release="v1.2.3" />
      </LocaleProvider>,
    );
    // A popover's button from `sm`, a sheet's below.
    expect(
      within(screen.getByRole("contentinfo")).getAllByRole("button", { name: words }),
    ).toHaveLength(2);
  });
});

describe("New clip", () => {
  it.each([0, 1])(
    "puts the caret in the home page's paste box while it shows, leaving nothing (link %i)",
    (which) => {
      const focus = vi.fn();
      stopAnswering = answerNewClip(focus);
      renderHeader();
      const pressed = fireEvent.click(defined(newClipLinks()[which]));
      expect(pressed).toBe(false); // the link's own move is canceled
      expect(focus).toHaveBeenCalledOnce();
      expect(useRouter().push).not.toHaveBeenCalled();
    },
  );

  it("goes home from any other page", () => {
    renderHeader();
    fireEvent.click(defined(newClipLinks()[0]));
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith("/");
    stopAnswering = answerNewClip(vi.fn()); // takes the request home, as the home page would
  });

  it("leaves a press for a new tab to the browser", () => {
    renderHeader();
    expect(fireEvent.click(defined(newClipLinks()[0]), { metaKey: true })).toBe(true);
    expect(useRouter().push).not.toHaveBeenCalled();
  });
});

describe("the phone's menu", () => {
  it("opens a sheet with the field, the language and the theme", async () => {
    renderHeader();
    const menu = screen.getByRole("button", { name: "Menu" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);
    const sheet = await screen.findByRole("dialog", { name: "Menu" });
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(sheet.querySelector("input[type=text], input:not([type])")).not.toBeNull();
    screen.getByRole("radiogroup", { name: "Language" });
    screen.getByRole("radiogroup", { name: "Theme" });
  });
});

describe("opening a clip by name from the header", () => {
  it.each([
    ["the phone's menu", "Menu", "Menu"],
    ["the tablet's popover", "Open a clip by name", "Open a clip by name"],
  ])("closes %s once it opened one", async (_, button, panelName) => {
    renderHeader();
    fireEvent.click(screen.getByRole("button", { name: button }));
    const panel = await screen.findByRole("dialog", { name: panelName });
    const field = within(panel).getByRole("textbox");
    fireEvent.change(field, { target: { value: "fine-name" } });
    fireEvent.submit(field);
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith("/clip#fine-name");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: panelName })).toBeNull());
  });
});
