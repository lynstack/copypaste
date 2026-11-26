import { DEFAULT_REALTIME_LOG_SETTINGS } from "@copypaste/config/define";
import { createLogger } from "@copypaste/logger/logger";
import config from "../realtime.config.ts";
import { REALTIME_LOG_EVENTS } from "./log-events.ts";

/** Writes one line for `event`, with LOG_LEVEL, LOG_FORMAT and OTEL_SERVICE_NAME as the app. */
export const log = createLogger(REALTIME_LOG_EVENTS, config.log, DEFAULT_REALTIME_LOG_SETTINGS);
