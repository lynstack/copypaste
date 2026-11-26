import { publicJwkOf } from "@copypaste/protocol/settings";
import { describeRealtimeServer, newServerSecrets } from "@copypaste/realtime-conformance/suite";
import { startRealtimeServer } from "./server.ts";
import { createTokenVerifier } from "./token.ts";

/** Where the server listens: an address no other process takes beside the tests. */
const LOOPBACK = "127.0.0.1";

describeRealtimeServer({
  name: "apps/realtime-node",
  start: async () => {
    const { signingKey, serverSecret } = newServerSecrets();
    const server = await startRealtimeServer({
      port: 0,
      host: LOOPBACK,
      verify: await createTokenVerifier(publicJwkOf(JSON.stringify(signingKey.jwk))),
      serverSecret,
    });
    return {
      wsUrl: `ws://${LOOPBACK}:${server.port}`,
      httpOrigin: `http://${LOOPBACK}:${server.port}`,
      serverSecret,
      signingKey,
      close: () => server.close(),
    };
  },
});
