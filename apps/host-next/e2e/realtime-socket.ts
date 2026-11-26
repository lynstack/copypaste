import { REALTIME_PORT } from "@copypaste/e2e/servers";

/** The live-sync websocket, on the local stack's Realtime or on our realtime server. */
export const REALTIME_SOCKET = new RegExp(
  `/realtime/v1/websocket|^ws://localhost:${REALTIME_PORT}/`,
);
