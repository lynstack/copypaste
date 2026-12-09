import type { ClientConfig } from "@copypaste/client/client-config";
import { vi } from "vitest";
import type { ShellConfig } from "../config";

/** What a test sets of a shell; each left out takes the value of a host with none of it. */
type ShellSettings = {
  /** The pages' settings beyond `basePath` (""), as a host may give them, valid or not. */
  client?: Partial<Record<keyof ClientConfig, string>>;
  /**
   * The origins the file store lets browsers reach; a function that throws for one it can't;
   * null for a host that runs without a file store.
   */
  files?: string[] | (() => string[]) | null;
  /** The site's password; null leaves it open. */
  password?: string | null;
  log?: ShellConfig["log"];
};

/** A shell as a host makes one, on `settings` instead of its environment. */
export function shellConfig({
  client = {},
  files = [],
  password = null,
  log = vi.fn(),
}: ShellSettings = {}): ShellConfig {
  const browserOrigins = typeof files === "function" ? files : () => files ?? [];
  return {
    site: { url: () => new URL("https://copy.example"), deploymentId: () => null },
    client: () => ({ basePath: "", ...client }) as ClientConfig,
    password: () => password,
    log,
    // The proxy reads only where browsers reach the store; the rest of a driver is the API's.
    storage: () =>
      files === null ? null : ({ browserOrigins } as unknown as ReturnType<ShellConfig["storage"]>),
  };
}
