"use client";

import { stunServersOf } from "@copypaste/client/live-sync-settings";
import { clientConfig } from "#/shared/config";
import { browserPeers } from "#/shared/direct-transfer";
import { saveAsItArrives, savesAsItArrives } from "#/shared/download";
import { serverNow } from "#/shared/lib";
import type { TransferDevices } from "./tab-transfers";
import { loadHistory, updateHistory, watchHistory } from "./transfer-history";

/** What a tab's transfers use in a page: WebRTC, STUN, the download worker, local storage. */
export const browserDevices: TransferDevices = {
  peers: browserPeers,
  // Checked as the host was built (`writtenAtBuild`), so a list read here is one it takes.
  stunUrls: () => stunServersOf(clientConfig()),
  saving: { possible: savesAsItArrives, save: (file) => saveAsItArrives(file) },
  newId: () => crypto.randomUUID(),
  history: {
    load: (clip) => loadHistory(clip),
    update: (clip, change) => updateHistory(clip, change),
    watch: watchHistory,
  },
  // The server's clock, as a clip's expiry is on it.
  now: serverNow,
};
