import { defined, NAME_CASE } from "@copypaste/vitest-config";
import { context, createContextKey } from "@opentelemetry/api";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { LoggableError } from "./exception.ts";
import { createLogger, failure, type EventSpec } from "./logger.ts";
import { LogFormat, LogLevel, type LogSettings } from "./settings.ts";
import { consoleSpies, expectOneLine, inSpan, SAMPLED_SPAN } from "./testing/index.ts";

const DEFAULTS: LogSettings = { level: "info", format: "json", serviceName: "test-service" };

/** What an error's message can quote, as a clip's name or content: never in a line. */
const SECRET = "secret-clip-name";

/** A registry as an app writes one: a failure, and an event with attributes of its own. */
const EVENTS = {
  thing_failed: failure("error", "The thing failed"),
  thing_done: {
    level: "info",
    describe: ({ count }: { count: number }) => ({
      message: "Did the thing",
      attributes: { "thing.count": count },
    }),
  } satisfies EventSpec<{ count: number }>,
  thing_traced: {
    level: "debug",
    describe: () => ({ message: "Traced the thing", attributes: {} }),
  } satisfies EventSpec<Record<string, never>>,
};

/** `env`'s `name` by `schema`, `fallback` when unset; throws naming it, as a config does. */
function setting<T>(
  env: Record<string, string>,
  name: string,
  schema: v.GenericSchema<string, T>,
  fallback: T,
) {
  const value = env[name];
  if (!value) return fallback;
  const result = v.safeParse(schema, value);
  if (!result.success) throw new LoggableError(`${name} ${result.issues[0].message}`);
  return result.output;
}

/** A logger reading `env` on every line, as an app's reads its settings; throws for a bad one. */
function loggerOn(env: Record<string, string>) {
  const settings = (): LogSettings => ({
    level: setting(env, "LOG_LEVEL", LogLevel, DEFAULTS.level),
    format: setting(env, "LOG_FORMAT", LogFormat, DEFAULTS.format),
    serviceName: setting(env, "OTEL_SERVICE_NAME", v.string(), DEFAULTS.serviceName),
  });
  return createLogger(EVENTS, settings, DEFAULTS);
}

describe("createLogger", () => {
  it("writes an error as one JSON line to stderr, its stack's frames without its message", () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    const error = new TypeError(`Failed: ${SECRET}`);
    loggerOn({})("thing_failed", { error });
    const line = expectOneLine(spies.error);
    expect(line).not.toContain("\n");
    expect(line).not.toContain(SECRET);
    expect(JSON.parse(line)).toEqual({
      timestamp: "2026-11-20T08:00:00.000Z",
      level: "error",
      message: "The thing failed",
      "event.name": "thing_failed",
      "service.name": "test-service",
      "exception.type": "TypeError",
      "error.type": "TypeError",
      "exception.stacktrace": defined(error.stack).split("\n").slice(1).join("\n"),
    });
  });

  it("writes a LoggableError's message, in JSON and pretty lines", () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    const error = new LoggableError("No function copypaste.find_clip");
    loggerOn({})("thing_failed", { error });
    loggerOn({ LOG_FORMAT: "pretty" })("thing_failed", { error });
    const [json, pretty] = spies.error.mock.calls.map(([line]) => String(line));
    expect(JSON.parse(defined(json))).toMatchObject({
      message: "The thing failed",
      "exception.type": "Error",
      "exception.message": "No function copypaste.find_clip",
    });
    expect(defined(pretty).split("\n")[0]).toBe(
      "2026-11-20T08:00:00.000Z ERROR thing_failed: The thing failed exception.type=Error" +
        " exception.message=No function copypaste.find_clip error.type=Error",
    );
  });

  it.each([
    { case: "a stack with no frame", stack: `Error: ${SECRET}` },
    { case: "no stack", stack: undefined },
    { case: "a stack that isn't text", stack: 42 },
  ])("writes no stack for an Error with $case", ({ stack }) => {
    const spies = consoleSpies();
    const error = new Error(SECRET);
    Object.defineProperty(error, "stack", { value: stack });
    loggerOn({})("thing_failed", { error });
    const line = JSON.parse(expectOneLine(spies.error));
    expect(Object.keys(line)).not.toContain("exception.stacktrace");
    expect(JSON.stringify(line)).not.toContain(SECRET);
  });

  it.each([
    { flags: 1, written: "01" },
    { flags: 0, written: "00" },
  ])("writes the active span's trace context, flags $written", ({ flags, written }) => {
    const spies = consoleSpies();
    inSpan({ ...SAMPLED_SPAN, traceFlags: flags }, () => loggerOn({})("thing_done", { count: 1 }));
    expect(JSON.parse(expectOneLine(spies.info))).toMatchObject({
      trace_id: SAMPLED_SPAN.traceId,
      span_id: SAMPLED_SPAN.spanId,
      trace_flags: written,
    });
  });

  it.each([
    { case: "no span is active", run: (fn: () => void) => fn() },
    {
      case: "the span's context is invalid",
      run: (fn: () => void) =>
        inSpan({ ...SAMPLED_SPAN, traceId: "00000000000000000000000000000000" }, fn),
    },
  ])("writes no trace context when $case", ({ run }) => {
    const spies = consoleSpies();
    run(() => loggerOn({})("thing_done", { count: 1 }));
    const line = JSON.parse(expectOneLine(spies.info));
    expect(Object.keys(line)).toEqual([
      "timestamp",
      "level",
      "message",
      "event.name",
      "service.name",
      "thing.count",
    ]);
  });

  it("leaves no context manager registered once a line is written in a span", () => {
    consoleSpies();
    inSpan(SAMPLED_SPAN, () => loggerOn({})("thing_done", { count: 1 }));
    const key = createContextKey("test");
    const carried = context.with(context.active().setValue(key, true), () =>
      context.active().getValue(key),
    );
    expect(carried).toBeUndefined();
  });

  it("writes the trace context on a pretty line too", () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    inSpan(SAMPLED_SPAN, () => loggerOn({ LOG_FORMAT: "pretty" })("thing_done", { count: 2 }));
    expect(expectOneLine(spies.info)).toBe(
      "2026-11-20T08:00:00.000Z INFO  thing_done: Did the thing thing.count=2" +
        ` trace_id=${SAMPLED_SPAN.traceId} span_id=${SAMPLED_SPAN.spanId} trace_flags=01`,
    );
  });

  it("names the service OTEL_SERVICE_NAME gives", () => {
    const spies = consoleSpies();
    loggerOn({ OTEL_SERVICE_NAME: "copypaste-docker" })("thing_failed", { error: new Error("x") });
    expect(JSON.parse(expectOneLine(spies.error))).toMatchObject({
      "service.name": "copypaste-docker",
    });
  });

  it.each([
    { case: "a string", error: SECRET, type: "_OTHER" },
    { case: "null", error: null, type: "_OTHER" },
    { case: "an object with a code", error: { code: "ECONNRESET" }, type: "ECONNRESET" },
    {
      case: "a database error, its message and details",
      error: { message: SECRET, details: `Key (slug)=(${SECRET})`, hint: "", code: "23505" },
      type: "23505",
    },
    { case: "a database error with no code", error: { message: SECRET, code: "" }, type: "_OTHER" },
    {
      case: "an object whose code isn't text",
      error: { message: SECRET, code: 42 },
      type: "_OTHER",
    },
  ])("logs $case by its type alone", ({ error, type }) => {
    const spies = consoleSpies();
    loggerOn({})("thing_failed", { error });
    const line = expectOneLine(spies.error);
    expect(line).not.toContain(SECRET);
    expect(Object.keys(JSON.parse(line))).toEqual([
      "timestamp",
      "level",
      "message",
      "event.name",
      "service.name",
      "error.type",
    ]);
    expect(JSON.parse(line)).toMatchObject({ message: "The thing failed", "error.type": type });
  });

  it("writes info to stdout, with the event's own attributes", () => {
    const spies = consoleSpies();
    loggerOn({})("thing_done", { count: 3 });
    expect(spies.error).not.toHaveBeenCalled();
    expect(JSON.parse(expectOneLine(spies.info))).toMatchObject({
      level: "info",
      "event.name": "thing_done",
      message: "Did the thing",
      "thing.count": 3,
    });
  });

  it("drops lines below LOG_LEVEL", () => {
    const spies = consoleSpies();
    const log = loggerOn({ LOG_LEVEL: "error" });
    log("thing_done", { count: 0 });
    log("thing_failed", { error: new Error("x") });
    expect(spies.info).not.toHaveBeenCalled();
    expect(JSON.parse(expectOneLine(spies.error))).toMatchObject({ "event.name": "thing_failed" });
  });

  it("writes debug lines to stdout only at LOG_LEVEL=debug", () => {
    const spies = consoleSpies();
    loggerOn({})("thing_traced", {});
    expect(spies.debug).not.toHaveBeenCalled();
    loggerOn({ LOG_LEVEL: "debug" })("thing_traced", {});
    expect(JSON.parse(expectOneLine(spies.debug))).toMatchObject({
      level: "debug",
      "event.name": "thing_traced",
    });
  });

  it("writes a line a person reads with LOG_FORMAT=pretty, the frames below it", () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    const error = new Error(SECRET);
    loggerOn({ LOG_FORMAT: "pretty" })("thing_failed", { error });
    const [head, ...stack] = expectOneLine(spies.error).split("\n");
    expect(head).toBe(
      "2026-11-20T08:00:00.000Z ERROR thing_failed: The thing failed exception.type=Error" +
        " error.type=Error",
    );
    expect(stack.join("\n")).toBe(defined(error.stack).split("\n").slice(1).join("\n"));
  });

  it("writes a pretty line without a stack when the event has none", () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    loggerOn({ LOG_FORMAT: "pretty" })("thing_done", { count: 2 });
    expect(expectOneLine(spies.info)).toBe(
      "2026-11-20T08:00:00.000Z INFO  thing_done: Did the thing thing.count=2",
    );
  });

  it("falls back to the defaults on a malformed setting, saying so once", () => {
    const spies = consoleSpies();
    const log = loggerOn({ LOG_LEVEL: "verbose" });
    log("thing_done", { count: 0 });
    log("thing_done", { count: 0 });
    expect(JSON.parse(expectOneLine(spies.warn))).toMatchObject({
      level: "warn",
      "event.name": "log_config_error",
      "service.name": "test-service",
      message: "A log setting is malformed; the defaults apply",
      "exception.message": "LOG_LEVEL must be one of debug, info, warn, error",
      "error.type": "Error",
    });
    expect(spies.info).toHaveBeenCalledTimes(2);
  });

  it("says so again when a setting turns malformed after it read well", () => {
    const spies = consoleSpies();
    const env: Record<string, string> = { LOG_LEVEL: "verbose" };
    const log = loggerOn(env);
    log("thing_done", { count: 0 });
    env.LOG_LEVEL = "info";
    log("thing_done", { count: 0 });
    env.LOG_LEVEL = "loud";
    log("thing_done", { count: 0 });
    log("thing_done", { count: 0 });
    expect(spies.warn.mock.calls.map(([line]) => JSON.parse(String(line)))).toMatchObject([
      { "exception.message": "LOG_LEVEL must be one of debug, info, warn, error" },
      { "exception.message": "LOG_LEVEL must be one of debug, info, warn, error" },
    ]);
    expect(spies.warn).toHaveBeenCalledTimes(2);
    expect(spies.info).toHaveBeenCalledTimes(4);
  });

  it("puts both settings back to their defaults when one is malformed", () => {
    const spies = consoleSpies();
    loggerOn({ LOG_LEVEL: "error", LOG_FORMAT: "text" })("thing_done", { count: 0 });
    expect(JSON.parse(expectOneLine(spies.info))).toMatchObject({ "event.name": "thing_done" });
  });

  it("names its own event in snake_case, as log events are", () => {
    const spies = consoleSpies();
    loggerOn({ LOG_FORMAT: "text" })("thing_done", { count: 0 });
    expect(JSON.parse(expectOneLine(spies.warn))["event.name"]).toMatch(NAME_CASE.snake);
  });
});
