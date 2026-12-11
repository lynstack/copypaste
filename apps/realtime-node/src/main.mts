// `pnpm realtime`: CopyPaste's realtime server, for NEXT_PUBLIC_REALTIME_DRIVER=copypaste
// (docs/architecture/live-sync.md), on the settings realtime.config.ts names.
import config from "../realtime.config.ts";
import { log } from "./log.ts";
import { startRealtimeServer } from "./server.ts";
import { createTokenVerifier } from "./token.ts";

try {
  const server = await startRealtimeServer({
    port: config.port(),
    verify: await createTokenVerifier(config.publicJwk()),
    serverSecret: config.serverSecret(),
    maxConnections: config.maxConnections(),
    maxChannelMembers: config.maxChannelMembers(),
    ...config.usageLimits(),
  });
  log("realtime_server_started", { port: server.port });
  const stop = () => void server.close().then(() => process.exit(0));
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch (error) {
  log("realtime_server_error", { error });
  process.exitCode = 1;
}
