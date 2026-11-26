import { createLiveSync } from "@lynstack/copypaste/host/api";
import { configuredSite } from "@/server/configured-site";
import { log } from "@/server/logger";

export const GET = createLiveSync({ ...configuredSite, log });
