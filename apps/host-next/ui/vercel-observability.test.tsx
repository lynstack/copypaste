// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { BeforeSendEvent as PageviewEvent } from "@vercel/analytics/react";
import { expect, it, vi } from "vitest";
import { VercelObservability } from "./vercel-observability";

type Tracked<E> = {
  route: string;
  path?: string;
  beforeSend: (event: E) => E;
  basePath?: string;
  configString?: string;
};

type VitalEvent = { type: "vital"; url: string; route?: string };

const tracked = vi.hoisted(() => ({
  analytics: null as Tracked<PageviewEvent> | null,
  speedInsights: null as Tracked<VitalEvent> | null,
}));

vi.mock("@vercel/analytics/react", () => ({
  Analytics: (props: Tracked<PageviewEvent>) => {
    tracked.analytics = props;
    return null;
  },
}));
vi.mock("@vercel/speed-insights/react", () => ({
  SpeedInsights: (props: Tracked<VitalEvent>) => {
    tracked.speedInsights = props;
    return null;
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/paste/secret-clip" }));

const SECRET_URL = "https://copy.example/paste/secret-clip?x=1#k";

it("reports a typed clip name below the base path as not found, outside the page's config", () => {
  vi.stubEnv("NODE_ENV", "production");
  render(<VercelObservability settings={{}} basePath="/paste" />);
  expect(tracked.analytics?.route).toBe("/paste/not-found");
  expect(tracked.analytics?.path).toBe("/paste/not-found");
  const pageview = { type: "pageview", url: SECRET_URL } as const;
  expect(tracked.analytics?.beforeSend(pageview).url).toBe("https://copy.example/paste/not-found");
});

it("reports Speed Insights' vitals without a clip name, on Vercel's settings", () => {
  vi.stubEnv("NODE_ENV", "production");
  render(
    <VercelObservability
      settings={{ basePath: "/_vercel", configString: "{}" }}
      basePath="/paste"
    />,
  );
  expect(tracked.speedInsights?.route).toBe("/paste/not-found");
  expect(tracked.speedInsights?.basePath).toBe("/_vercel");
  expect(tracked.speedInsights?.configString).toBe("{}");
  const vital = { type: "vital", url: SECRET_URL, route: "/paste/not-found" } as const;
  expect(tracked.speedInsights?.beforeSend(vital)).toStrictEqual({
    ...vital,
    url: "https://copy.example/paste/not-found",
  });
});

it("loads no script outside a production build, nor without Vercel's settings", () => {
  for (const [mode, settings] of [
    ["development", {}],
    ["production", null],
  ] as const) {
    vi.stubEnv("NODE_ENV", mode);
    tracked.analytics = null;
    tracked.speedInsights = null;
    const { container } = render(<VercelObservability settings={settings} basePath="/paste" />);
    expect(container.innerHTML).toBe("");
    expect(tracked.analytics).toBeNull();
    expect(tracked.speedInsights).toBeNull();
  }
});
