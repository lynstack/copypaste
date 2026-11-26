import type { ShellConfig } from "../config";
import { REQUEST_ID_HEADER } from "../log";
import { describeProxy } from "../testing";
import { decideProxy } from "./proxy-decision";

// What a plain fetch handler makes of each decision: the second framework the suite holds the
// decision to, beside Next.js's adapter.
const GOES_ON = "x-test-goes-on";
const FORWARDED_ID = "x-test-forwarded-id";

function fetchProxy(config: ShellConfig) {
  return async (request: Request): Promise<Response> => {
    const decision = await decideProxy(config, request);
    switch (decision.kind) {
      case "host":
        return new Response("the host's", { headers: { [GOES_ON]: "host" } });
      case "answer":
        return decision.response;
      case "pass":
        return new Response("the app's", {
          headers: {
            ...decision.responseHeaders,
            [GOES_ON]: "app",
            [FORWARDED_ID]: decision.requestHeaders.get(REQUEST_ID_HEADER) ?? "",
          },
        });
    }
  };
}

describeProxy({
  name: "a fetch handler",
  make: fetchProxy,
  passedThrough: (response) => response.headers.has(GOES_ON),
  forwardedId: (response) => response.headers.get(FORWARDED_ID),
});
