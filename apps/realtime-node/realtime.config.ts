// Every setting of the realtime server, and the environment variable each comes from: the
// public half of the app's signing key, the app's server secret, and how many connections it
// holds (.env.example says what each holds).
import { defineRealtimeConfig, env } from "@copypaste/config/define";

export default defineRealtimeConfig({
  port: env("PORT"),
  publicKey: env("REALTIME_PUBLIC_KEY"),
  serverSecret: env("REALTIME_SERVER_SECRET"),
  maxConnections: env("REALTIME_MAX_CONNECTIONS"),
  maxChannelMembers: env("REALTIME_MAX_CHANNEL_MEMBERS"),
  log: {
    level: env("LOG_LEVEL"),
    format: env("LOG_FORMAT"),
    serviceName: env("OTEL_SERVICE_NAME"),
  },
});
