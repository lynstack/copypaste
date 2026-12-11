import { describe, expect, it } from "vitest";
import { readme } from "./readme.ts";
import type { HostSelection } from "../selection.ts";
import { ONE_EACH, standaloneHost } from "../test/selections.ts";

const ownRealtime: HostSelection = { ...ONE_EACH, realtime: ["copypaste"] };

const onPnpm = (selection: HostSelection) => standaloneHost(selection, "pnpm");

describe("readme", () => {
  it("is titled by the host's name, and lists what it is made of", () => {
    const file = readme("my-paste", standaloneHost({ ...ONE_EACH, runtimes: ["vercel", "node"] }));
    expect(file.startsWith("# my-paste\n")).toBe(true);
    expect(file).toContain("- Runs on: Vercel and a Node server in Docker\n");
    expect(file).toContain("- Database: Supabase's REST API\n");
    expect(file).toContain("- Files: an S3-compatible bucket\n");
    expect(file).toContain("- Live sync: Supabase Realtime\n");
  });

  it("names the generator, but nothing in the project is the generator's", () => {
    const file = readme("x", standaloneHost(ONE_EACH));
    expect(file).toContain("Made with `@lynstack/create-copypaste`.");
    expect(file).toContain("and are yours to change.\n");
    expect(file).not.toContain("copypaste.host.json");
  });

  it("joins two choices of an axis with and", () => {
    const file = readme("x", standaloneHost({ ...ONE_EACH, db: ["postgrest", "postgres"] }));
    expect(file).toContain(
      "- Database: Supabase's REST API and a Postgres connection of its own\n",
    );
  });

  it.each([
    [
      "npm",
      standaloneHost(ONE_EACH),
      ["npm install", "npm run db:migrate", "npm run dev", "npm create @lynstack/copypaste@latest"],
    ],
    [
      "pnpm",
      onPnpm(ONE_EACH),
      ["pnpm install", "pnpm db:migrate", "pnpm dev", "pnpm create @lynstack/copypaste@latest"],
    ],
  ] as const)("runs its steps with %s", (_manager, host, commands) => {
    const file = readme("x", host);
    for (const command of commands) expect(file).toContain(`\`${command}\``);
  });

  it("starts the realtime server as a step of its own, for a host on ours", () => {
    const file = readme("x", standaloneHost(ownRealtime));
    expect(file).toContain("4. Start the realtime server: `cd realtime`");
    expect(file).toContain("5. `npm run dev`");
    expect(file).toContain("and the realtime image in `realtime/compose.yml` to the same");
  });

  it("has no realtime step for a host on Supabase's", () => {
    const file = readme("x", standaloneHost(ONE_EACH));
    expect(file).not.toContain("realtime server");
    expect(file).toContain(
      "3. Apply the migrations to the Supabase project `DATABASE_URL` names: " +
        "`npm run db:migrate`.\n4. `npm run dev`",
    );
    expect(file).toContain(
      "to a newer version, then apply\nits migrations before the new version serves, as you first did.\n" +
        "Nothing writes this project's files again: they are yours.",
    );
  });

  it("says what to set before the site is public", () => {
    const file = readme("x", standaloneHost(ONE_EACH));
    expect(file).toContain("## Open it to the public\n");
    expect(file).toContain("/docs/limits.md#before-you-open-a-site) lists\nwhat to set.\n");
  });

  it("puts each runtime's way to deploy a paragraph apart", () => {
    const file = readme("x", standaloneHost({ ...ONE_EACH, runtimes: ["vercel", "node"] }));
    expect(file).toContain("walks\nthrough it.\n\n### A Node server\n");
  });

  it.each([
    ["vercel", "### Vercel", "/deploy/vercel.md"],
    ["node", "### A Node server", "/deploy/node-server.md"],
  ] as const)("says how to deploy on %s", (runtime, heading, page) => {
    const file = readme("x", standaloneHost({ ...ONE_EACH, runtimes: [runtime] }));
    expect(file).toContain(`${heading}\n`);
    expect(file).toContain(`https://github.com/lynstack/copypaste/blob/main/docs${page}`);
  });

  it("builds and starts without Docker with the host's package manager", () => {
    const file = readme("x", onPnpm({ ...ONE_EACH, runtimes: ["node"] }));
    expect(file).toContain("Without Docker, `pnpm build` then `pnpm start`.");
  });

  it("migrates a Postgres of the host's own as its superuser, then makes the app's login", () => {
    const file = readme("x", standaloneHost({ ...ONE_EACH, runtimes: ["node"], db: ["postgres"] }));
    expect(file).toContain(
      "   DATABASE_URL=postgresql://postgres:…@localhost:5432/copypaste npm run db:migrate\n",
    );
    expect(file).toContain("Then make the app's own login, the user `DATABASE_URL` names");
    expect(file).toContain(
      "docker compose run --rm -e DATABASE_URL=postgresql://postgres:…@db-host:5432/copypaste migrate",
    );
    expect(file).toContain("and the app as a login of its own\nthat you make after the first");
    expect(file).toContain("as you first did (as the database's superuser).\n");
    // Its steps are a blank line apart, as Prettier writes a list of several paragraphs.
    expect(file).toContain("holds.\n\n3. Apply the migrations as the database's superuser");
  });

  it("migrates a Supabase project with the URL the host's settings name", () => {
    const file = readme("x", standaloneHost({ ...ONE_EACH, runtimes: ["node"] }));
    expect(file).toContain("Fill in `.env` as `.env.example` says, then:\n");
    expect(file).toContain("node-server.md) walks through it.\n\n## Open it to the public");
    expect(file).toContain("\ndocker compose run --rm migrate   # once, and after each upgrade\n");
    expect(file).not.toContain("superuser");
  });

  it("fills in realtime/.env before a Node server on ours starts", () => {
    const file = readme("x", standaloneHost({ ...ownRealtime, runtimes: ["node"] }));
    expect(file).toContain(
      "Fill in `.env` as `.env.example` says, and `realtime/.env` as `realtime/.env.example` says",
    );
  });

  it("tells a host on Vercel and ours where to run the realtime server", () => {
    const onVercel = readme("x", standaloneHost(ownRealtime));
    expect(onVercel).toContain("Vercel's functions hold no websocket: run `realtime/` on a server");
    expect(onVercel).toContain("set `NEXT_PUBLIC_REALTIME_URL` to its `wss://` origin");
    expect(readme("x", standaloneHost(ONE_EACH))).not.toContain("websocket");
  });
});
