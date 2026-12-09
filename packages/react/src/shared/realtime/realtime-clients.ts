import { liveSyncSettings, LiveSyncSetupError } from "@copypaste/client/live-sync-settings";
import type { ConnectTransport, RealtimeTransport, TransportOf } from "@copypaste/client/realtime";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import { clientConfig } from "#/shared/config";

/**
 * The transports a host installs in the browser, by the name NEXT_PUBLIC_REALTIME_DRIVER gives
 * each: an `import()` of its subpath, loaded only once chosen, so the page downloads no other.
 */
export type InstalledRealtimeClients = {
  [D in RealtimeDriverName]?: () => Promise<TransportOf<D>>;
};

let installed: InstalledRealtimeClients | null = null;

const install = (clients: InstalledRealtimeClients) => {
  installed = clients;
};

/**
 * The component a host renders in its root layout (`createRootLayout`'s `realtimeClients`) to give
 * the page the transports it installs. Call it in a `"use client"` file of the host's, whose
 * `import()`s the browser's bundler then follows; it renders nothing.
 */
export function createRealtimeClients(clients: InstalledRealtimeClients): () => null {
  return function RealtimeClients() {
    // Set where the live-sync modules read it, before the page below it renders.
    install(clients);
    return null;
  };
}

/**
 * The transport the host installs for `driver`, loaded. Rejects with `LiveSyncSetupError`, naming
 * those it installs, when it installs none for that server, or gave none at all.
 */
async function loadTransport(
  driver: RealtimeDriverName,
): Promise<RealtimeTransport<LiveSyncSettings>> {
  if (!installed) {
    throw new LiveSyncSetupError("No realtime clients: render createRealtimeClients' component");
  }
  // A loader listed by a server's name takes that server's settings, which a caller's are.
  const load = installed[driver] as
    (() => Promise<RealtimeTransport<LiveSyncSettings>>) | undefined;
  if (!load) {
    const listed = Object.keys(installed).join(", ") || "none";
    throw new LiveSyncSetupError(
      `NEXT_PUBLIC_REALTIME_DRIVER is ${driver}, which this host doesn't install (${listed})`,
    );
  }
  return load();
}

/**
 * Starts loading `driver`'s transport and what it connects with, resolving once it has; never
 * rejects: a server the host doesn't install fails where it connects, which says why
 * (`connectRealtimeClient`).
 */
export function preloadRealtimeClient(driver: RealtimeDriverName): Promise<void> {
  return loadTransport(driver)
    .then((transport) => transport.preload())
    .catch(() => {});
}

/**
 * How to connect to the realtime server `settings` name, with the transport the host installs
 * for it, loaded (and what it connects with, started). Rejects as `loadTransport` does.
 */
async function connectRealtimeClient(settings: LiveSyncSettings): Promise<ConnectTransport> {
  const transport = await loadTransport(settings.driver);
  const connect = transport.configure(settings);
  transport.preload();
  return connect;
}

/**
 * The host runs without live sync (`NO_LIVE_SYNC`): there is nothing to connect to, now or on a
 * retry, and nothing for the host to fix.
 */
export class NoLiveSyncError extends Error {
  override name = "NoLiveSyncError";
}

/**
 * How to connect to the realtime server the host's settings name (`connectRealtimeClient`).
 * Rejects with `NoLiveSyncError` for a host that runs without live sync, with `LiveSyncSetupError`
 * for settings missing or wrong, and as `loadTransport` does.
 */
export async function connectHostRealtime(): Promise<ConnectTransport> {
  const settings = liveSyncSettings(clientConfig());
  if (!settings) throw new NoLiveSyncError("This host runs without live sync");
  return connectRealtimeClient(settings);
}
