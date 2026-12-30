import { mountAnnouncer } from "@lynstack/gom-react/announce";

export { announce } from "@lynstack/gom-react/announce";

// The announcer outlives the components that speak through it, and takes no words for its first
// moment in the page. Each test starts with one of its own that is past that moment, so it finds
// what was said as soon as it was.

/** gom's announcer in the page, taking words at once; nothing where there is no page. */
export function readyAnnouncer(): void {
  if (typeof document === "undefined") return;
  mountAnnouncer();
  for (const region of document.querySelectorAll<HTMLElement>("[data-gom-announcer]")) {
    region.dataset.readyAt = "0";
  }
}

export function takeAnnouncerOut(): void {
  if (typeof document === "undefined") return;
  document.querySelectorAll("[data-gom-announcer]").forEach((region) => region.remove());
}
