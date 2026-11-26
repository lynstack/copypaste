import { NAME_CASE } from "@copypaste/vitest-config";
import { expect, it } from "vitest";
import { LOG_EVENTS } from "./log-events";

it.each(Object.keys(LOG_EVENTS))("spells the app's log event %s in snake_case", (event) => {
  expect(event).toMatch(NAME_CASE.snake);
});

it("describes a request the framework caught by its handler and digest, never the message", () => {
  const error = new TypeError("Failed on secret-name");
  const request = { method: "GET", route: "/copypaste-app/[lang]/[...rest]/page", id: "req-1" };
  const line = LOG_EVENTS.request_error.describe({ error, request, handler: "page", digest: "d1" });
  expect(JSON.stringify(line)).not.toContain("secret-name");
  expect(line).toEqual({
    message: "The framework caught a server error",
    attributes: {
      "http.request.method": "GET",
      "http.route": "/copypaste-app/[lang]/[...rest]/page",
      "request.id": "req-1",
      "exception.type": "TypeError",
      "exception.stacktrace": expect.any(String),
      "error.type": "TypeError",
      "request.handler": "page",
      "react.error.digest": "d1",
    },
  });
});
