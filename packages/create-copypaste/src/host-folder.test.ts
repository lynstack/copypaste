import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import generator from "../package.json" with { type: "json" };
import { planOfHost } from "./host-folder.ts";
import type { HostSpec } from "./selection.ts";
import { ONE_EACH, standaloneHost, workspaceHost } from "./test/selections.ts";

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A folder `apps/my-host` under a root of its own, holding `workspaceYaml` when given. */
function hostFolder(workspaceYaml?: string): string {
  root = mkdtempSync(path.join(tmpdir(), "host-folder-"));
  if (workspaceYaml !== undefined)
    writeFileSync(path.join(root, "pnpm-workspace.yaml"), workspaceYaml);
  const folder = path.join(root, "apps", "my-host");
  mkdirSync(folder, { recursive: true });
  return folder;
}

const manifestOf = (folder: string, host: HostSpec, copypaste?: string) =>
  JSON.parse(String(planOfHost(folder, host, copypaste).get("package.json"))) as {
    name: string;
    dependencies: Record<string, string>;
  };

describe("planOfHost", () => {
  it("names a standalone host's package for its folder, on the generator's version", () => {
    const manifest = manifestOf(hostFolder(), standaloneHost(ONE_EACH));
    expect(manifest.name).toBe("my-host");
    expect(manifest.dependencies["@lynstack/copypaste"]).toBe(generator.version);
  });

  it("installs a standalone host's package at the specifier given", () => {
    const { dependencies } = manifestOf(hostFolder(), standaloneHost(ONE_EACH), "file:/p.tgz");
    expect(dependencies["@lynstack/copypaste"]).toBe("file:/p.tgz");
  });

  it("names a workspace host's versions by the workspace's root above it", () => {
    const folder = hostFolder('catalog:\n  "@opentelemetry/api": 1.10.0\n');
    const { dependencies } = manifestOf(folder, workspaceHost(ONE_EACH));
    expect(dependencies["@lynstack/copypaste"]).toBe("workspace:*");
    expect(dependencies["@opentelemetry/api"]).toBe("catalog:");
  });

  it("builds a workspace host's image from the workspace's root, at the host's path in it", () => {
    const folder = hostFolder("catalog:\n  postgres: 4.1.1\n");
    const host = workspaceHost({ ...ONE_EACH, runtimes: ["node"] });
    const dockerfile = String(planOfHost(folder, host).get("Dockerfile"));
    expect(dockerfile).toContain("pnpm --filter my-host build\n");
    expect(dockerfile).toContain('CMD ["node", "apps/my-host/server.js"]\n');
  });

  it("refuses a workspace host in no workspace", () => {
    const folder = hostFolder();
    expect(() => planOfHost(folder, workspaceHost(ONE_EACH))).toThrow(
      `${folder} is in no pnpm workspace`,
    );
  });
});
