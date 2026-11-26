import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { gitignore, SECRET_PATTERNS, standaloneDockerignore } from "./ignore-files.ts";

const lines = (file: string) => file.split("\n");

describe("the secrets a host keeps out", () => {
  // Docker matches a pattern from the context's root alone unless it starts with **/.
  it("are every .env file but the example and every key, at any depth", () => {
    expect(SECRET_PATTERNS).toEqual(["**/.env*", "!**/.env.example", "**/*.pem"]);
  });

  it("are the workspace's own .dockerignore's", () => {
    for (const pattern of SECRET_PATTERNS) {
      expect(lines(repoFile(".dockerignore"))).toContain(pattern);
    }
  });
});

describe.each([
  ["standaloneDockerignore", standaloneDockerignore],
  ["gitignore", gitignore],
])("%s", (_name, file) => {
  it("leaves out every secret, and what installing and building leave", () => {
    for (const pattern of SECRET_PATTERNS) expect(lines(file())).toContain(pattern);
    expect(file()).toMatch(/^(\*\*\/)?node_modules$/m);
    expect(file()).toMatch(/^(\*\*\/)?\.next$/m);
  });
});
