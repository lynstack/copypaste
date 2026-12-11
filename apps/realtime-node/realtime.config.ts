// Every setting of the realtime server, and the environment variable each comes from: the
// public half of the app's signing key, the app's server secret, and what it holds and sends in
// all and for each client address (.env.example says what each holds).
import { defineRealtimeConfig, env } from "@copypaste/config/define";

export default defineRealtimeConfig({
  port: env("PORT"),
  publicKey: env("REALTIME_PUBLIC_KEY"),
  serverSecret: env("REALTIME_SERVER_SECRET"),
  maxConnections: env("REALTIME_MAX_CONNECTIONS"),
  maxChannelMembers: env("REALTIME_MAX_CHANNEL_MEMBERS"),
  clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
  addressMaxConnections: env("REALTIME_ADDRESS_MAX_CONNECTIONS"),
  addressDailyMb: env("REALTIME_ADDRESS_DAILY_MB"),
  dailyMb: env("REALTIME_DAILY_MB"),
  log: {
    level: env("LOG_LEVEL"),
    format: env("LOG_FORMAT"),
    serviceName: env("OTEL_SERVICE_NAME"),
  },
});
