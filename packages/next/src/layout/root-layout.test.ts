import type { AppConfig } from "@copypaste/host/config";
import { RELEASE_TAG } from "@copypaste/host/release";
import { ShareWorker, SiteFooter, SiteHeader } from "@copypaste/react/app/layout";
import { MESSAGES } from "@copypaste/react/shared/i18n";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRootLayout } from "./root-layout";

const language = vi.hoisted(() => ({ current: "vi" }));
vi.mock("next/root-params", () => ({ lang: async () => language.current }));

const config = {
  site: { url: () => new URL("https://copy.example"), deploymentId: () => null },
  client: () => ({}),
} as unknown as AppConfig;

/** The host's transports, which the layout renders above the app. */
const HostRealtime = () => null;
const OPTIONS = { documentClassName: "", realtimeClients: HostRealtime };

/** `node` as the element it must be, to read its props. */
const props = (node: ReactNode) =>
  (isValidElement(node) ? node : expect.unreachable()) as ReactElement<{
    className: string;
    children: ReactNode[];
    release: string;
    logo: unknown;
  }>;

describe("the root layout on its config", () => {
  it("names the site by the config's address, in the page's language", async () => {
    const metadata = await createRootLayout(config, OPTIONS).generateMetadata();
    expect(String(metadata.metadataBase)).toBe("https://copy.example/");
    // Prerendered for every site: without files, which only some take.
    const title = MESSAGES.vi.site.title("CopyPaste", false);
    expect(metadata.title).toEqual({ default: title, template: "%s · CopyPaste" });
    expect(metadata.description).toBe(MESSAGES.vi.site.description);
    expect(`${title} ${metadata.description}`).not.toMatch(/tệp/);
  });

  it("titles every page with the name the site sets", async () => {
    const named = { ...config, client: () => ({ basePath: "", siteName: "Acme Paste" }) };
    const metadata = await createRootLayout(named, OPTIONS).generateMetadata();
    expect(metadata.title).toEqual({
      default: MESSAGES.vi.site.title("Acme Paste", false),
      template: "%s · Acme Paste",
    });
  });

  it("answers 404 for a language it doesn't speak", async () => {
    language.current = "fr";
    try {
      await expect(createRootLayout(config, OPTIONS).generateMetadata()).rejects.toThrow(
        /NEXT_HTTP_ERROR_FALLBACK;404/,
      );
    } finally {
      language.current = "vi";
    }
  });

  it("prerenders a copy for each language", () => {
    expect(createRootLayout(config, OPTIONS).generateStaticParams()).toEqual([
      { lang: "en" },
      { lang: "vi" },
    ]);
  });

  it("puts the host's classes on the document, its transports above the app, and what it adds at the end of the body", async () => {
    const added = "the host's analytics";
    const { RootLayout } = createRootLayout(config, {
      documentClassName: "host-fonts",
      realtimeClients: HostRealtime,
      bodyEnd: () => added,
    });
    const html = await RootLayout({ children: null });
    expect(props(html).props.className).toBe("host-fonts");
    const body = props(props(html).props.children[1]);
    expect(body.type).toBe("body");
    expect(body.props.children.at(-1)).toBe(added);
    // First inside the client's config, so it is set before any page below renders.
    const app = props(body.props.children[0]);
    expect(props(app.props.children[0]).type).toBe(HostRealtime);
  });

  it.each([
    ["a site that brands none", undefined, null],
    ["a site that brands none of its themes", () => ({}), null],
    [
      "a branded site",
      () => ({ light: { primary: "#00785f", primaryForeground: "oklch(1 0 0)" } }),
      ":root:root:not(.dark){--primary:#00785f;--primary-foreground:oklch(1 0 0);--ring:#00785f}",
    ],
  ])("puts the brand's style in the head of %s", async (_, brand, style) => {
    const branded = { ...config, site: { ...config.site, brand } } as AppConfig;
    const html = await createRootLayout(branded, OPTIONS).RootLayout({ children: null });
    const head = props(props(html).props.children[0]);
    const tags = head.props.children.filter(isValidElement) as ReactElement<{ children: string }>[];
    const found = tags.find((tag) => tag.type === "style");
    expect(found?.props.children ?? null).toBe(style);
  });

  it("ends the app with the footer, showing the tag of the release the code is at", async () => {
    const html = await createRootLayout(config, OPTIONS).RootLayout({ children: null });
    const body = props(props(html).props.children[1]);
    const navigation = props(props(body.props.children[0]).props.children[1]);
    const app = props(navigation.props.children).props.children;
    const footer = props(app.at(-1));
    expect(footer.type).toBe(SiteFooter);
    expect(footer.props.release).toBe(RELEASE_TAG);
  });

  it("registers the share worker on every page, inside the client's config it reads", async () => {
    const html = await createRootLayout(config, OPTIONS).RootLayout({ children: null });
    const body = props(props(html).props.children[1]);
    const app = props(body.props.children[0]);
    const children = (app.props.children as unknown[]).filter(isValidElement);
    expect(children.map((child) => child.type)).toContain(ShareWorker);
  });

  it.each([
    ["the host's", "the host's mark"],
    ["no", undefined],
  ])("gives the header and the footer %s logo", async (_, logo) => {
    const { RootLayout } = createRootLayout(config, { ...OPTIONS, logo });
    const html = await RootLayout({ children: null });
    const body = props(props(html).props.children[1]);
    const navigation = props(props(body.props.children[0]).props.children[1]);
    const app = props(navigation.props.children).props.children;
    const [header, footer] = [props(app[0]), props(app.at(-1))];
    expect(header.type).toBe(SiteHeader);
    expect([header.props.logo, footer.props.logo]).toEqual([logo, logo]);
  });
});
