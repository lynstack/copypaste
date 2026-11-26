import { createHomeMetadata } from "@lynstack/copypaste/next/routes";
import { configuredSite } from "@/server/configured-site";

export { HomePage as default } from "@lynstack/copypaste/react/pages/home";
export const generateMetadata = createHomeMetadata(configuredSite);
