/** Whether closing the tab now would ask first: a `beforeunload` a listener canceled. */
export function leavingAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
