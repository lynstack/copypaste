import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { DB_SCHEMA } from "./database.ts";

/** The schemas a file's text names in the first match of `pattern`, split on commas. */
const named = (text: string, pattern: RegExp) =>
  (text.match(pattern)?.[1] ?? "").split(",").map((name) => name.trim().replaceAll('"', ""));

// Files that can't import the constant restate it: the local stack's.
describe("DB_SCHEMA, restated where it can't be imported", () => {
  it.each([
    [
      "the local stack's PostgREST",
      repoFile("infra/docker/supabase.yml"),
      /PGRST_DB_SCHEMAS: (.+)/,
    ],
    ["the types it generates", repoFile("infra/docker/stack.mts"), /included_schemas=(\w+)/],
  ])("is among the schemas %s names", (_where, text, pattern) => {
    expect(named(text, pattern)).toContain(DB_SCHEMA);
  });
});
