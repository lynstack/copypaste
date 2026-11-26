import { describe, expect, it } from "vitest";
import { choicesOf } from "./env-example.ts";
import { ONE_EACH, standaloneHost, workspaceHost } from "../test/selections.ts";

const onPostgres = { ...ONE_EACH, db: ["postgres"] } as const;

describe("choicesOf", () => {
  it.each([
    ["a workspace", workspaceHost(onPostgres), true, "pnpm"],
    ["an npm", standaloneHost(onPostgres, "npm"), false, "npm"],
    ["a pnpm", standaloneHost(onPostgres, "pnpm"), false, "pnpm"],
  ] as const)(
    "takes %s host's drivers, where it sits and its package manager",
    (_case, host, workspace, packageManager) => {
      expect(choicesOf(host)).toEqual({
        db: ["postgres"],
        storage: ONE_EACH.storage,
        realtime: ONE_EACH.realtime,
        workspace,
        packageManager,
      });
    },
  );
});
