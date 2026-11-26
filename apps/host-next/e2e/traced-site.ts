import { sitePath, HOST_START, type e2eSite, type E2eServer } from "@copypaste/e2e/servers";

/** Where a server of the same build, sending its spans to `COLLECTOR_PORT`, listens. */
export const TRACED_PORT = 27133;
/** Where the stand-in collector (`otlp-collector.mts`) listens. */
export const COLLECTOR_PORT = 27134;
/** The `service.name` the traced server's spans carry. */
export const TRACED_SERVICE = "copypaste-e2e";

/**
 * The stand-in collector, then the same build as `site` served again at `TRACED_PORT`, tracing
 * to it: listed after `site.servers`, which Playwright starts first, so the build is done by then.
 */
export function tracedServers(site: ReturnType<typeof e2eSite>): E2eServer[] {
  const collector = `http://localhost:${COLLECTOR_PORT}`;
  const reuseExistingServer = !process.env.CI;
  return [
    {
      command: "node e2e/otlp-collector.mts",
      url: `${collector}/received`,
      env: { PORT: String(COLLECTOR_PORT) },
      reuseExistingServer,
    },
    {
      command: HOST_START,
      url: `http://localhost:${TRACED_PORT}${sitePath("/")}`,
      env: {
        ...site.env,
        PORT: String(TRACED_PORT),
        SITE_PASSWORD: "",
        OTEL_EXPORTER_OTLP_ENDPOINT: collector,
        OTEL_SERVICE_NAME: TRACED_SERVICE,
      },
      reuseExistingServer,
    },
  ];
}
