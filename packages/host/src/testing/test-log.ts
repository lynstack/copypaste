import { createLogger } from "@copypaste/logger/logger";
import { type LogSettings } from "@copypaste/logger/settings";
import { LOG_EVENTS } from "../log";

const SETTINGS: LogSettings = { level: "debug", format: "json", serviceName: "copypaste-test" };

/** The app's log, as a host makes it, writing every line to the console tests spy on. */
export const testLog = createLogger(LOG_EVENTS, () => SETTINGS, SETTINGS);
