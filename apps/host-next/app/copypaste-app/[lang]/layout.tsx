import "@/ui/globals.css";
import { createRootLayout } from "@lynstack/copypaste/next/layout";
import { vercelAnalytics } from "@/copypaste.config";
import { configuredSite } from "@/server/configured-site";
import { documentClassName } from "@/ui/fonts";
import { PageAnalytics } from "@/ui/page-analytics";
import { RealtimeClients } from "@/ui/realtime-clients";

const { RootLayout, generateMetadata, generateStaticParams } = createRootLayout(configuredSite, {
  documentClassName,
  realtimeClients: RealtimeClients,
  // This host's analytics: Vercel's, on Vercel only.
  bodyEnd: () => (
    <PageAnalytics settings={vercelAnalytics()} basePath={configuredSite.client().basePath} />
  ),
});

export { RootLayout as default, generateMetadata, generateStaticParams };
