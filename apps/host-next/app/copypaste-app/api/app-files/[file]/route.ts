import { createAppFiles } from "@lynstack/copypaste/next/app-files";
import { configuredSite } from "@/server/configured-site";

// The app's manifest, download and share workers and icons, which the rewrites send here from
// where the app serves them.
export const { GET, generateStaticParams } = createAppFiles(configuredSite);
