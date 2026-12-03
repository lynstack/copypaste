import type { ShellConfig } from "@copypaste/host/config";
import { decideProxy } from "@copypaste/host/proxy";
import { NextResponse, type NextRequest } from "next/server";

/** What a host adds to the app's proxy. */
export type ProxyOptions = {
  /**
   * The host's own proxy, run on each path that is the host's (`pathOwner`), and only there: its
   * response is the request's. Unset, those paths go on untouched.
   */
  host?: (request: NextRequest) => Response | Promise<Response>;
};

/**
 * The app's proxy as Next.js runs one, before every request, static files included: what
 * `decideProxy` decides, a path of the host's own left to `options.host`, else as it is.
 */
export function createProxy(config: ShellConfig, options: ProxyOptions = {}) {
  return async function proxy(request: NextRequest): Promise<Response> {
    const decision = await decideProxy(config, request);
    switch (decision.kind) {
      case "host":
        return options.host ? options.host(request) : NextResponse.next();
      case "answer":
        return decision.response;
      case "pass":
        return NextResponse.next({
          request: { headers: decision.requestHeaders },
          headers: decision.responseHeaders,
        });
    }
  };
}
