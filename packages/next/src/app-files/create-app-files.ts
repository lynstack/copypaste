import { APP_FILES, serveAppFile, type AppFile } from "@copypaste/host/app-files";
import type { SiteConfig } from "@copypaste/host/config";

/**
 * The route of the app's files on `config` (`APP_FILES_ROUTE`), which the rewrites send each to.
 * Each reads nothing from the request, so Next.js prerenders it at build, from
 * `generateStaticParams`.
 */
export function createAppFiles(config: SiteConfig) {
  return {
    async GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
      return serveAppFile(config, (await params).file);
    },
    generateStaticParams: (): { file: AppFile }[] => APP_FILES.map((file) => ({ file })),
  };
}
