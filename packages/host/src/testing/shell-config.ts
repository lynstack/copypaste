import type { ClientConfig } from "@copypaste/client/client-config";
import type { BrandTokens } from "@copypaste/ui/brand";
import { vi } from "vitest";
import type { ShellConfig } from "../config";

/** What a test sets of a shell; each left out takes the value of a host with none of it. */
type ShellSettings = {
  /** The pages' settings beyond `basePath` (""), as a host may give them, valid or not. */
  client?: Partial<Record<keyof ClientConfig, string>>;
  /**
   * The origins browsers reach the file store at, none for a host that runs without one; or a
   * function, which throws as a malformed setting does.
   */
  files?: string[] | (() => string[]);
  /** The site's password; null leaves it open. */
  password?: string | null;
  log?: ShellConfig["log"];
  /** The site's brand colors; none, a host whose config reads none. */
  brand?: BrandTokens;
};

/** A shell as a host makes one, on `settings` instead of its environment. */
export function shellConfig({
  client = {},
  files = [],
  password = null,
  log = vi.fn(),
  brand,
}: ShellSettings = {}): ShellConfig {
  return {
    site: {
      url: () => new URL("https://copy.example"),
      deploymentId: () => null,
      ...(brand === undefined ? {} : { brand: () => brand }),
    },
    client: () => ({ basePath: "", ...client }) as ClientConfig,
    password: () => password,
    log,
    fileOrigins: typeof files === "function" ? files : () => files,
  };
}
