import "server-only";
import { DEFAULT_LOG_SETTINGS } from "@lynstack/copypaste/config/define";
import { LOG_EVENTS } from "@lynstack/copypaste/host/log";
import { createLogger } from "@lynstack/copypaste/logger/logger";
import config from "@/copypaste.config";

/**
 * Writes one line for `event` to stdout or stderr, as JSON for a log service or, with
 * `LOG_FORMAT=pretty`, for a person. Lines below `LOG_LEVEL` are dropped; while a setting is
 * malformed the defaults are used, and the first line of each such run reports it
 * (`log_config_error`).
 */
export const log = createLogger(LOG_EVENTS, config.log, DEFAULT_LOG_SETTINGS);
