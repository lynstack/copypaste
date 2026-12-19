import type { RealtimeDriver } from "@copypaste/protocol/realtime-drivers";
import type { SigningKey } from "@copypaste/protocol/server";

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
