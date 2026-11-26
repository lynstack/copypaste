// A tracing SDK a Node.js server registers on the app's settings, its spans sent through
// `redactSpans`. Loads OpenTelemetry's SDK: a host that traces nothing imports none of it.
export { SAMPLERS, startConfiguredTracing, startTracing, type TracingConfig } from "./tracing";
