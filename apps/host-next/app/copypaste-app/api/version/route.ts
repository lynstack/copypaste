import { createAppVersion } from "@lynstack/copypaste/host/api";
import { configuredSite } from "@/server/configured-site";

export const GET = createAppVersion(configuredSite);
