// `pnpm test:realtime-conformance`: the suite against a realtime server already running, in any
// language, at REALTIME_URL, started with REALTIME_SERVER_SECRET and the public half of the
// REALTIME_SIGNING_KEY given here, which the suite signs with. REALTIME_HTTP_ORIGIN: where it takes
// announcements, when not REALTIME_URL's.
import { signingKeyFrom, type SigningKey } from "@copypaste/protocol/server";
import { realtimeHttpOrigin } from "@copypaste/protocol/wire";
import { describeRealtimeServer } from "./index.ts";

const setting = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}, which the suite needs`);
  return value;
};

describeRealtimeServer({
  name: "the server at REALTIME_URL",
  start: async () => {
    const wsUrl = setting("REALTIME_URL");
    return {
      wsUrl,
      httpOrigin: process.env.REALTIME_HTTP_ORIGIN || realtimeHttpOrigin(new URL(wsUrl).origin),
      serverSecret: setting("REALTIME_SERVER_SECRET"),
      signingKey: signingKeyFrom(JSON.parse(setting("REALTIME_SIGNING_KEY")) as SigningKey["jwk"]),
      close: async () => {},
    };
  },
});
