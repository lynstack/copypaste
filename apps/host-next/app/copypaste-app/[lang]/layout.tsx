import "@/ui/globals.css";
import { createRootLayout } from "@lynstack/copypaste/next/layout";
import { vercelObservabilitySettings } from "@/copypaste.config";
import { configuredSite } from "@/server/configured-site";
import { documentClassName } from "@/ui/fonts";
import { RealtimeClients } from "@/ui/realtime-clients";
import { VercelObservability } from "@/ui/vercel-observability";

const { RootLayout, generateMetadata, generateStaticParams } = createRootLayout(configuredSite, {
  documentClassName,
  realtimeClients: RealtimeClients,
  // Vercel Web Analytics and Speed Insights, on Vercel only.
  bodyEnd: () => (
    <VercelObservability
      settings={vercelObservabilitySettings()}
      basePath={configuredSite.client().basePath}
    />
  ),
});

export { RootLayout as default, generateMetadata, generateStaticParams };
