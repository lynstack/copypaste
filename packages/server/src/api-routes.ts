import { getClipByLink, getFileUrlByLink, grantRealtimeByLink } from "./by-link.ts";
import { runCleanup } from "./cleanup.ts";
import { removeClip } from "./clip-delete.ts";
import {
  dropClipEntries,
  getInboxByLink,
  listClipEntries,
  sendEntryByLink,
} from "./clip-entries.ts";
import { changeClipExpiry } from "./clip-expiry.ts";
import { getClip } from "./clip-get.ts";
import { addKeySlot, rekeyClip } from "./clip-key.ts";
import { addClipLink, listClipLinks, removeClipLink } from "./clip-links.ts";
import { revealClip } from "./clip-reveal.ts";
import { saveClip } from "./clip-save.ts";
import { startFileUpload } from "./file-upload.ts";
import { confirmFileUpload, getFileUrl, removeFile } from "./file.ts";
import { checkHealth } from "./health.ts";
import { grantRealtimeAccess } from "./realtime-access.ts";
import type { ServerDeps } from "./server-deps.ts";
import { getSiteSettings } from "./site-settings.ts";

/** Every API route, each running on `deps`. */
export function createApiRoutes(deps: ServerDeps) {
  return {
    runCleanup: runCleanup(deps),
    checkHealth: checkHealth(deps),
    saveClip: saveClip(deps),
    removeClip: removeClip(deps),
    changeClipExpiry: changeClipExpiry(deps),
    getClip: getClip(deps),
    revealClip: revealClip(deps),
    addKeySlot: addKeySlot(deps),
    rekeyClip: rekeyClip(deps),
    addClipLink: addClipLink(deps),
    removeClipLink: removeClipLink(deps),
    listClipLinks: listClipLinks(deps),
    getClipByLink: getClipByLink(deps),
    grantRealtimeByLink: grantRealtimeByLink(deps),
    getFileUrlByLink: getFileUrlByLink(deps),
    getInboxByLink: getInboxByLink(deps),
    sendEntryByLink: sendEntryByLink(deps),
    listClipEntries: listClipEntries(deps),
    dropClipEntries: dropClipEntries(deps),
    confirmFileUpload: confirmFileUpload(deps),
    getFileUrl: getFileUrl(deps),
    removeFile: removeFile(deps),
    startFileUpload: startFileUpload(deps),
    grantRealtimeAccess: grantRealtimeAccess(deps),
    getSiteSettings: getSiteSettings(deps),
  };
}
