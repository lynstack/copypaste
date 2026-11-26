import { createLogger } from "@copypaste/logger/logger";
import { type LogSettings } from "@copypaste/logger/settings";
import { SERVER_LOG_EVENTS } from "../log-events.ts";

const SETTINGS: LogSettings = { level: "debug", format: "json", serviceName: "copypaste-test" };

/** The API's own log, as a host makes it, writing every line to the console tests spy on. */
export const testLog = createLogger(SERVER_LOG_EVENTS, () => SETTINGS, SETTINGS);
