import { NAME_CASE } from "@copypaste/vitest-config";
import { expect, it } from "vitest";
import { SERVER_LOG_EVENTS } from "./log-events.ts";

it.each(Object.keys(SERVER_LOG_EVENTS))("spells the API's log event %s in snake_case", (event) => {
  expect(event).toMatch(NAME_CASE.snake);
});
