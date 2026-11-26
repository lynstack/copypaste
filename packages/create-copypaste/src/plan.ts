import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { realtimeEnvExample } from "@copypaste/config/variables";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import { hostCompose, realtimeCompose, workspaceCompose } from "./generated/compose.ts";
import {
  standaloneDockerfile,
  workspaceDockerfile,
  type WorkspaceHost,
} from "./generated/dockerfile.ts";
import { choicesOf, envExampleFile } from "./generated/env-example.ts";
import { gitignore, standaloneDockerignore } from "./generated/ignore-files.ts";
import { driversFile, realtimeClientsFile } from "./generated/installed-drivers.ts";
import { packageJson, type Specifier } from "./generated/package-json.ts";
import { readme } from "./generated/readme.ts";
import { vercelJson } from "./generated/vercel-json.ts";
import { PACKAGE_MANAGER_USE } from "./package-managers.ts";
import type { HostSelection, HostSpec, Runtime } from "./selection.ts";

/** The templates' root: beside src/ in the workspace, beside dist/ in the published package. */
export const TEMPLATES_ROOT = fileURLToPath(new URL("../templates/", import.meta.url));

/** A host's files by their path in it ("/"-separated): text, or bytes (an icon). */
export type HostPlan = Map<string, string | Uint8Array>;

/**
 * What a plan needs beside the host's spec: its package's name, how it names versions, where it
 * sits in its workspace (for a host placed in one), and the folder its templates are in
 * (`TEMPLATES_ROOT` unless a test gives its own).
 */
export type PlanOptions = {
  name: string;
  specifier: Specifier;
  workspace?: WorkspaceHost;
  templates?: string;
};

/**
 * The template folders `selection` takes files from: its framework's, then each choice's of the
 * other axes that has one.
 */
export function templateFolders(selection: HostSelection, templates = TEMPLATES_ROOT): string[] {
  const folders = [
    `framework/${selection.framework}`,
    ...selection.runtimes.map((runtime) => `runtime/${runtime}`),
    ...selection.db.map((driver) => `db/${driver}`),
    ...selection.storage.map((driver) => `storage/${driver}`),
    ...selection.realtime.map((driver) => `realtime/${driver}`),
  ];
  return folders.filter((folder) => existsSync(path.join(templates, folder)));
}

/** Text files are written as text, so a check compares them as text; the rest as bytes. */
const BINARY = /\.(png|ico)$/;

/** Every file under `folder` of `templates`, by its path relative to `folder`. */
function templateFiles(templates: string, folder: string): [string, string | Uint8Array][] {
  const root = path.join(templates, folder);
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const at = path.relative(root, file).split(path.sep).join("/");
      return [
        at,
        BINARY.test(at) ? new Uint8Array(readFileSync(file)) : readFileSync(file, "utf8"),
      ];
    });
}

type TextFile = [path: string, text: string];

/** The image's files, which differ by where the host sits. */
function imageFiles(host: HostSpec, options: PlanOptions): TextFile[] {
  if (host.placement === "standalone") {
    return [
      ["Dockerfile", standaloneDockerfile(host)],
      [".dockerignore", standaloneDockerignore()],
      ["compose.yml", hostCompose(host)],
    ];
  }
  // The workspace's own .dockerignore keeps its secrets out, at the build's root.
  if (options.workspace === undefined)
    throw new Error("A host in a workspace needs its path in it");
  return [
    ["Dockerfile", workspaceDockerfile(host, options.workspace)],
    ["compose.yml", workspaceCompose(host, options.workspace)],
  ];
}

/** The files each runtime adds from code. */
const RUNTIME_FILES: Record<Runtime, (host: HostSpec, options: PlanOptions) => TextFile[]> = {
  vercel: () => [["vercel.json", vercelJson()]],
  node: imageFiles,
};

/**
 * The files each realtime driver adds from code: a host outside the workspace on ours runs the
 * server from its image (the workspace runs apps/realtime-node).
 */
const REALTIME_FILES: Record<RealtimeDriverName, (host: HostSpec) => TextFile[]> = {
  supabase: () => [],
  copypaste: (host) =>
    host.placement === "standalone"
      ? [
          ["realtime/compose.yml", realtimeCompose()],
          ["realtime/.env.example", realtimeEnvExample(choicesOf(host))],
        ]
      : [],
};

/**
 * The `packageManager` field `host` pins: its package manager's, for a standalone host (one in
 * the workspace takes the workspace's).
 */
const pinnedOf = (host: HostSpec) =>
  host.placement === "standalone" ? PACKAGE_MANAGER_USE[host.packageManager].pinned : null;

/** What `host` adds to its package.json: a workspace host's own fields; a standalone one, none. */
const overlayOf = (host: HostSpec) => (host.placement === "workspace" ? host.package : {});

/** The files a placement adds from code: a workspace host's guide is its own. */
function placementFiles(host: HostSpec, options: PlanOptions): TextFile[] {
  if (host.placement === "workspace") return [];
  return [
    ["README.md", readme(options.name, host)],
    // Written from code: npm leaves every .gitignore out of a package it publishes.
    [".gitignore", gitignore()],
  ];
}

/** The files the generator writes from code, which differ by what is chosen. */
function generatedFiles(host: HostSpec, options: PlanOptions): TextFile[] {
  const { selection } = host;
  return [
    [".env.example", envExampleFile(host)],
    [
      "package.json",
      packageJson(options.name, selection, options.specifier, overlayOf(host), pinnedOf(host)),
    ],
    ["server/drivers.ts", driversFile(selection)],
    ["ui/realtime-clients.tsx", realtimeClientsFile(selection)],
    ...selection.runtimes.flatMap((runtime) => RUNTIME_FILES[runtime](host, options)),
    ...selection.realtime.flatMap((driver) => REALTIME_FILES[driver](host)),
    ...placementFiles(host, options),
  ];
}

/** The axes a host takes several choices of. */
const SET_AXES = ["runtimes", "db", "storage", "realtime"] as const;

/** Throws unless each axis of `selection` names each of its choices once. */
function assertEachOnce(selection: HostSelection): void {
  for (const axis of SET_AXES) {
    const named: readonly string[] = selection[axis];
    const twice = named.find((choice, at) => named.indexOf(choice) !== at);
    if (twice !== undefined) throw new Error(`${axis} names ${twice} twice`);
  }
}

/**
 * Every file of the host `host` describes. Throws when two sources write one path: each file
 * comes from one template folder, or from code, never one over another.
 */
export function planHost(host: HostSpec, options: PlanOptions): HostPlan {
  assertEachOnce(host.selection);
  const plan: HostPlan = new Map();
  const sources = new Map<string, string>();
  const add = (source: string, [at, content]: [string, string | Uint8Array]) => {
    const earlier = sources.get(at);
    if (earlier !== undefined) throw new Error(`${at} comes from both ${earlier} and ${source}`);
    sources.set(at, source);
    plan.set(at, content);
  };
  const { templates = TEMPLATES_ROOT } = options;
  for (const folder of templateFolders(host.selection, templates)) {
    for (const file of templateFiles(templates, folder)) add(`templates/${folder}`, file);
  }
  for (const file of generatedFiles(host, options)) add("the generator", file);
  return new Map([...plan].sort(([a], [b]) => (a < b ? -1 : 1)));
}
