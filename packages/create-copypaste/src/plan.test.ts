import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { format, getFileInfo, resolveConfig } from "prettier";
import { afterEach, describe, expect, it } from "vitest";
import { planHost, templateFolders, TEMPLATES_ROOT } from "./plan.ts";
import {
  EVERY_SELECTION,
  hostAt,
  ONE_EACH,
  standaloneHost,
  TEST_SPECIFIER,
  workspaceHost,
} from "./test/selections.ts";

const options = { name: "my-host", specifier: TEST_SPECIFIER };

let templates = "";
afterEach(() => rmSync(templates, { recursive: true, force: true }));

/** Templates of the folders and files `files` names, in a folder of their own. */
function templatesOf(files: Record<string, string>): string {
  templates = mkdtempSync(path.join(tmpdir(), "templates-"));
  for (const [at, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(templates, at)), { recursive: true });
    writeFileSync(path.join(templates, at), text);
  }
  return templates;
}

describe("templateFolders", () => {
  it("takes the framework's folder and each chosen driver's that exists", () => {
    const selection = {
      ...ONE_EACH,
      runtimes: ["vercel", "node"],
      db: ["postgrest", "postgres"],
    } as const;
    expect(templateFolders(selection)).toEqual(["framework/next", "runtime/node"]);
  });

  it("has a choice of the axes for every template folder there is", () => {
    const used = new Set(EVERY_SELECTION.flatMap((selection) => templateFolders(selection)));
    const folders = readdirSync(TEMPLATES_ROOT).flatMap((axis) =>
      readdirSync(path.join(TEMPLATES_ROOT, axis)).map((choice) => `${axis}/${choice}`),
    );
    expect(folders.sort()).toEqual([...used].sort());
  });
});

describe("planHost", () => {
  it("takes each template file at its path, and the generated files beside them", () => {
    const own = templatesOf({
      "framework/next/app/page.tsx": "page\n",
      "db/postgres/m.mts": "m\n",
    });
    const plan = planHost(standaloneHost({ ...ONE_EACH, db: ["postgres"] }), {
      ...options,
      templates: own,
    });
    expect([...plan.keys()]).toEqual([
      ".env.example",
      ".gitignore",
      "README.md",
      "app/page.tsx",
      "m.mts",
      "package.json",
      "server/drivers.ts",
      "ui/realtime-clients.tsx",
      "vercel.json",
    ]);
    expect(plan.get("app/page.tsx")).toBe("page\n");
  });

  it.each([
    ["two template folders", { "framework/next/x.ts": "a", "db/postgrest/x.ts": "b" }, "x.ts"],
    [
      "a template and the generator",
      { "framework/next/package.json": "{}" },
      "package.json comes from both templates/framework/next and the generator",
    ],
  ])("refuses a path that %s both write", (_case, files, message) => {
    const own = templatesOf(files);
    expect(() => planHost(standaloneHost(ONE_EACH), { ...options, templates: own })).toThrow(
      message,
    );
  });

  it("writes from code, for a host in the workspace with every driver, these files alone", () => {
    const own = templatesOf({ "framework/next/app/page.tsx": "page\n" });
    const every = {
      ...ONE_EACH,
      runtimes: ["vercel", "node"],
      db: ["postgrest", "postgres"],
      realtime: ["supabase", "copypaste"],
    } as const;
    const host = workspaceHost(every);
    const workspace = { path: "apps/my-host", name: "my-host" };
    const plan = planHost(host, { ...options, workspace, templates: own });
    expect([...plan.keys()]).toEqual([
      ".env.example",
      "Dockerfile",
      "app/page.tsx",
      "compose.yml",
      "package.json",
      "server/drivers.ts",
      "ui/realtime-clients.tsx",
      "vercel.json",
    ]);
  });

  it.each([
    ["runtimes", { runtimes: ["node", "node"] }, "runtimes names node twice"],
    ["db", { db: ["postgrest", "postgrest"] }, "db names postgrest twice"],
    ["storage", { storage: ["s3", "s3"] }, "storage names s3 twice"],
    [
      "realtime",
      { realtime: ["supabase", "copypaste", "supabase"] },
      "realtime names supabase twice",
    ],
  ] as const)("refuses a choice of %s named twice", (_axis, change, message) => {
    expect(() => planHost(standaloneHost({ ...ONE_EACH, ...change }), options)).toThrow(message);
  });

  it("reads icons as bytes and every other file as text", () => {
    const plan = planHost(standaloneHost(ONE_EACH), options);
    expect(plan.get("app/favicon.ico")).toBeInstanceOf(Uint8Array);
    expect(typeof plan.get("app/icon.svg")).toBe("string");
  });

  it("writes vercel.json only for a host on Vercel, and an image only for one on Node", () => {
    const onVercel = planHost(standaloneHost(ONE_EACH), options);
    expect(onVercel.has("vercel.json")).toBe(true);
    expect(onVercel.has("Dockerfile")).toBe(false);
    const onNode = planHost(standaloneHost({ ...ONE_EACH, runtimes: ["node"] }), options);
    expect(onNode.has("vercel.json")).toBe(false);
    expect(onNode.has("scripts/start-standalone.mts")).toBe(true);
    expect(onNode.has("Dockerfile")).toBe(true);
  });

  it.each([
    ["standalone", undefined, ["Dockerfile", ".dockerignore"], "npm ci"],
    // The workspace's own .dockerignore, at the build's root, keeps its secrets out.
    ["workspace", { path: "apps/my-host", name: "my-host" }, ["Dockerfile"], "--filter my-host"],
  ] as const)("writes a %s host's image files", (placement, workspace, files, install) => {
    const host = hostAt(placement, { ...ONE_EACH, runtimes: ["node"] });
    const plan = planHost(host, { ...options, ...(workspace ? { workspace } : {}) });
    expect([...plan.keys()].filter((at) => at.includes("docker") || at === "Dockerfile")).toEqual(
      [...files].sort(),
    );
    expect(plan.get("Dockerfile")).toContain(install);
  });

  it("writes .env.example of the settings the host reads, naming the drivers it must", () => {
    const own = standaloneHost({ ...ONE_EACH, db: ["postgres"], realtime: ["copypaste"] });
    const file = String(planHost(own, options).get(".env.example"));
    expect(file).toMatch(/^DB_DRIVER=postgres$/m);
    expect(file).toMatch(/^NEXT_PUBLIC_REALTIME_DRIVER=copypaste$/m);
    expect(file).not.toContain("SUPABASE_SECRET_KEY=");
    // A project of its own is told where docs/ is.
    expect(file).toContain("https://github.com/lynstack/copypaste/tree/main/docs");
  });

  it.each([
    ["a standalone host on Node and ours", "standalone", ["node"], ["copypaste"], true, true],
    ["a standalone host on Vercel and ours", "standalone", ["vercel"], ["copypaste"], false, true],
    ["a standalone host on Node and Supabase's", "standalone", ["node"], ["supabase"], true, false],
    ["a workspace host on Node and ours", "workspace", ["node"], ["copypaste"], true, false],
    ["a workspace host on Vercel and ours", "workspace", ["vercel"], ["copypaste"], false, false],
  ] as const)(
    "gives %s: compose.yml %s, realtime/ %s",
    (_c, placement, runtimes, realtime, app, own) => {
      const host = hostAt(placement, { ...ONE_EACH, runtimes, realtime });
      const workspace = { path: "apps/my-host", name: "my-host" };
      const plan = planHost(host, { ...options, workspace });
      expect(plan.has("compose.yml")).toBe(app);
      expect(plan.has("realtime/compose.yml")).toBe(own);
      expect(plan.has("realtime/.env.example")).toBe(own);
    },
  );

  it.each([
    ["a standalone host on pnpm", standaloneHost(ONE_EACH, "pnpm"), "pnpm@"],
    ["a standalone host on npm", standaloneHost(ONE_EACH, "npm"), undefined],
    ["a host in the workspace", workspaceHost(ONE_EACH), undefined],
  ] as const)("pins in package.json, for %s, its package manager's", (_case, host, pinned) => {
    const manifest = JSON.parse(String(planHost(host, options).get("package.json"))) as {
      packageManager?: string;
    };
    expect(manifest.packageManager?.slice(0, 5)).toBe(pinned);
  });

  it("writes a host without live sync no realtime server, driver or secret, and says so", () => {
    const without = { ...ONE_EACH, runtimes: ["node"], db: ["postgres"], realtime: [] } as const;
    const plan = planHost(standaloneHost(without), options);
    expect([...plan.keys()].filter((at) => at.startsWith("realtime/"))).toEqual([]);
    expect(String(plan.get("server/drivers.ts"))).toContain("  realtime: {},\n");
    expect(String(plan.get("ui/realtime-clients.tsx"))).toContain(
      "export const INSTALLED_CLIENTS: InstalledRealtimeClients = {};\n",
    );
    const env = String(plan.get(".env.example"));
    expect(env).toContain("\nNEXT_PUBLIC_REALTIME_DRIVER=none\n");
    expect(env).not.toMatch(/^(REALTIME_|NEXT_PUBLIC_REALTIME_URL|NEXT_PUBLIC_SUPABASE)/m);
    expect(String(plan.get("compose.yml"))).not.toContain("realtime");
    const readme = String(plan.get("README.md"));
    expect(readme).toContain("- Live sync: none (pages still save and load");
    expect(readme).not.toContain("realtime server");
  });

  it("writes a host without files no storage driver, store setting or file limit, and says so", () => {
    const plan = planHost(standaloneHost({ ...ONE_EACH, storage: [] }), options);
    expect(String(plan.get("server/drivers.ts"))).toContain("  storage: {},\n");
    const env = String(plan.get(".env.example"));
    expect(env).toContain("\nSTORAGE_DRIVER=none\n");
    expect(env).not.toMatch(/^(S3_|CLIP_MAX_FILE|CLIP_FILE_|FILE_STORAGE_)/m);
    expect(String(plan.get("README.md"))).toContain(
      "- Files: none (clips hold text alone); `STORAGE_DRIVER=none` says so",
    );
    // A host that takes files names its store, as no driver is the default.
    const withFiles = planHost(standaloneHost(ONE_EACH), options);
    expect(String(withFiles.get(".env.example"))).toContain("\nSTORAGE_DRIVER=s3\n");
    expect(String(withFiles.get("README.md"))).toContain("- Files: an S3-compatible bucket");
  });

  it("refuses a workspace host on Node without its path in the workspace", () => {
    const host = workspaceHost({ ...ONE_EACH, runtimes: ["node"] });
    expect(() => planHost(host, options)).toThrow("A host in a workspace needs its path in it");
  });

  // Prettier's settings for the repository: apps/host-next's files are checked as they are.
  // Formatting every file of every selection takes seconds under the full suite's load.
  it(
    "writes every file of every selection as Prettier formats it",
    { timeout: HEAVY_TEST_TIMEOUT_MS },
    async () => {
      const settings = await resolveConfig(import.meta.filename);
      // Each text once, by its path: most are the same template in every selection.
      const texts = new Map<string, { at: string; content: string; selection: string }>();
      for (const selection of EVERY_SELECTION) {
        for (const [at, content] of planHost(standaloneHost(selection), options)) {
          if (typeof content !== "string") continue;
          texts.set(`${at}\0${content}`, { at, content, selection: JSON.stringify(selection) });
        }
      }
      const unformatted: string[] = [];
      for (const { at, content, selection } of texts.values()) {
        const { inferredParser } = await getFileInfo(at);
        if (inferredParser === null) continue;
        const text = await format(content, { ...settings, filepath: at });
        if (text !== content) unformatted.push(`${at} (${selection})`);
      }
      expect(unformatted).toEqual([]);
    },
  );
});
