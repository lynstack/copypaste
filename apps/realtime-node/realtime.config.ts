// Every setting of the realtime server, and the environment variable each comes from: the
// public half of the app's signing key, and the app's server secret (.env.example says what each
// holds).
import { defineRealtimeConfig, env } from "@copypaste/config/define";

export default defineRealtimeConfig({
  port: env("PORT"),
  publicKey: env("REALTIME_PUBLIC_KEY"),
  serverSecret: env("REALTIME_SERVER_SECRET"),
  log: {
    level: env("LOG_LEVEL"),
    format: env("LOG_FORMAT"),
    serviceName: env("OTEL_SERVICE_NAME"),
  },
});
