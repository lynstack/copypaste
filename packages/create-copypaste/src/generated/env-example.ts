import { envExample, type HostChoices } from "@copypaste/config/variables";
import { packageManagerOf, type HostSpec } from "../selection.ts";

/**
 * What decides which settings `host` reads and how its .env.example words them: its drivers,
 * whether it is in the workspace, its package manager, and whether it runs on Vercel alone.
 */
export function choicesOf(host: HostSpec): HostChoices {
  const { db, storage, realtime, runtimes } = host.selection;
  const workspace = host.placement === "workspace";
  const onVercelAlone = runtimes.every((runtime) => runtime === "vercel");
  return {
    db,
    storage,
    realtime,
    workspace,
    packageManager: packageManagerOf(host),
    onVercelAlone,
  };
}

/** .env.example: every setting the host reads, with what each holds. */
export const envExampleFile = (host: HostSpec): string => envExample(choicesOf(host));
