// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { BeforeSendEvent } from "@vercel/analytics/react";
import { expect, it, vi } from "vitest";
import { PageAnalytics } from "./page-analytics";

type Tracked = {
  route: string;
  path: string;
  beforeSend: (event: BeforeSendEvent) => BeforeSendEvent;
};

const tracked = vi.hoisted(() => ({ props: null as Tracked | null }));

vi.mock("@vercel/analytics/react", () => ({
  Analytics: (props: Tracked) => {
    tracked.props = props;
    return null;
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/paste/secret-clip" }));

it("reports the app mounted under its base path without a clip name, outside the page's config", () => {
  vi.stubEnv("NODE_ENV", "production");
  render(<PageAnalytics settings={{}} basePath="/paste" />);
  expect(tracked.props?.route).toBe("/paste/clip");
  expect(tracked.props?.path).toBe("/paste/clip");
  const event = { type: "pageview", url: "https://copy.example/paste/secret-clip?x=1#k" } as const;
  expect(tracked.props?.beforeSend(event).url).toBe("https://copy.example/paste/clip");
});

it("loads no script outside a production build, nor without Vercel's settings", () => {
  for (const [mode, settings] of [
    ["development", {}],
    ["production", null],
  ] as const) {
    vi.stubEnv("NODE_ENV", mode);
    tracked.props = null;
    const { container } = render(<PageAnalytics settings={settings} basePath="/paste" />);
    expect(container.innerHTML).toBe("");
    expect(tracked.props).toBeNull();
  }
});
