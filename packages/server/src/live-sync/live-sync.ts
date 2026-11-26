import type { SigningKey } from "@copypaste/protocol/server";
import type { RealtimeDriver } from "./realtime-driver.ts";

/**
 * Live sync as the server takes part in it: the key it signs tokens and owner badges with, the
 * secret its channel names are keyed with, and the realtime server it announces through. Each is
 * read when first needed, and throws when its setting is missing.
 */
export type LiveSync = {
  signingKey: () => SigningKey;
  topicSecret: () => string;
  driver: () => RealtimeDriver;
};
