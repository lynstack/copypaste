/** The worker of `registration` once it is active; null if it never gets there. */
function activeWorker(registration: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  const { active } = registration;
  if (active) return Promise.resolve(active);
  const coming = registration.installing ?? registration.waiting;
  if (!coming) return Promise.resolve(null);
  return new Promise((resolve) => {
    coming.addEventListener("statechange", () => {
      if (coming.state === "activated") resolve(coming);
      if (coming.state === "redundant") resolve(null);
    });
  });
}

/**
 * Registers the service worker at `script` for `scope` alone (registering it again is a no-op
 * the browser may use to update it), and resolves to it once it is active; null where the
 * browser has no service workers (a private window of Firefox), refuses this one, or the worker
 * never becomes active.
 */
export async function registerServiceWorker(
  script: string,
  scope: string,
): Promise<ServiceWorker | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await activeWorker(await navigator.serviceWorker.register(script, { scope }));
  } catch {
    return null;
  }
}
