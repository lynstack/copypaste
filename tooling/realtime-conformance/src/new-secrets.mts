// `pnpm --filter @copypaste/realtime-conformance secrets`: new settings for a run, as env-file
// lines: the server's (REALTIME_PUBLIC_KEY, REALTIME_SERVER_SECRET), then the suite's own
// REALTIME_SIGNING_KEY, which CI keeps from the server it starts.
import { publicJwkOf } from "@copypaste/protocol/settings";
import { newServerSecrets } from "./harness.ts";

const { signingKey, serverSecret } = newServerSecrets();
const lines = {
  REALTIME_PUBLIC_KEY: JSON.stringify(publicJwkOf(JSON.stringify(signingKey.jwk))),
  REALTIME_SERVER_SECRET: serverSecret,
  REALTIME_SIGNING_KEY: JSON.stringify(signingKey.jwk),
};
process.stdout.write(
  Object.entries(lines)
    .map(([name, value]) => `${name}=${value}\n`)
    .join(""),
);
