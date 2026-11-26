import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DB_DRIVERS, STORAGE_DRIVERS } from "@copypaste/config/define";
import { REALTIME_DRIVERS } from "@copypaste/protocol/realtime-drivers";
import { afterEach, describe, expect, it } from "vitest";
import { EVERY_DRIVER } from "./combinations.ts";
import {
  createStandaloneReference,
  planOfReferenceHost,
  REFERENCE_HOST,
  writeReferenceHost,
} from "./reference-host.ts";
import { FRAMEWORKS, RUNTIMES } from "./selection.ts";

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A folder `apps/host-next` in a workspace of its own. */
function inWorkspace(): string {
  root = mkdtempSync(path.join(tmpdir(), "reference-host-"));
  writeFileSync(path.join(root, "pnpm-workspace.yaml"), "catalog:\n  postgres: 4.1.1\n");
  const folder = path.join(root, "apps", "host-next");
  mkdirSync(folder, { recursive: true });
  return folder;
}

type Manifest = {
  name: string;
  packageManager?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
};

const manifestIn = (folder: string) =>
  JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as Manifest;

describe("REFERENCE_HOST", () => {
  // The end-to-end suites run it, and its choices standalone: the combination they prove.
  it("is every driver, the one combination the end-to-end suites prove, in the workspace", () => {
    expect(REFERENCE_HOST.selection).toBe(EVERY_DRIVER.selection);
    expect(EVERY_DRIVER.selection).toEqual({
      framework: FRAMEWORKS[0],
      runtimes: RUNTIMES,
      db: DB_DRIVERS,
      storage: STORAGE_DRIVERS,
      realtime: REALTIME_DRIVERS,
    });
    expect(EVERY_DRIVER.proof).toBe("e2e");
    expect(REFERENCE_HOST.placement).toBe("workspace");
  });
});

describe("writeReferenceHost", () => {
  it("writes the reference host's files into a workspace's folder, with its own scripts", () => {
    const folder = inWorkspace();
    const written = writeReferenceHost(folder);
    expect(written).toEqual([...planOfReferenceHost(folder).keys()]);
    const manifest = manifestIn(folder);
    expect(manifest.name).toBe("host-next");
    expect(manifest.dependencies["@lynstack/copypaste"]).toBe("workspace:*");
    expect(manifest.scripts["test:e2e"]).toBe("playwright test");
  });

  it("writes over an edit, and nothing that is as generated", () => {
    const folder = inWorkspace();
    writeReferenceHost(folder);
    writeFileSync(path.join(folder, "proxy.ts"), "edited\n");
    expect(writeReferenceHost(folder)).toEqual(["proxy.ts"]);
    expect(readFileSync(path.join(folder, "proxy.ts"), "utf8")).toContain("createProxy");
  });
});

describe("createStandaloneReference", () => {
  it("writes its choices as a project of its own, on npm and the package given", () => {
    root = mkdtempSync(path.join(tmpdir(), "reference-host-"));
    const folder = path.join(root, "published");
    createStandaloneReference(folder, "file:/packs/copypaste.tgz");
    const manifest = manifestIn(folder);
    expect(manifest.dependencies["@lynstack/copypaste"]).toBe("file:/packs/copypaste.tgz");
    expect(manifest.packageManager).toBeUndefined();
    expect(manifest.scripts).not.toHaveProperty(["test:e2e"]);
    const readme = readFileSync(path.join(folder, "README.md"), "utf8");
    expect(readme).toContain("- Database: Supabase's REST API and a Postgres connection");
  });
});
