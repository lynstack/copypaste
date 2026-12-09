// `pnpm release:migrations`, which the root's `pnpm release:version` runs: writes every migration
// into released-migrations.json, so that none of them is edited from the release on.
import { writeFileSync } from "node:fs";
import { RELEASED_MIGRATIONS, releasingEveryMigration } from "./migration-files.ts";

const text = `${JSON.stringify(releasingEveryMigration(RELEASED_MIGRATIONS), null, 2)}\n`;
writeFileSync(new URL("released-migrations.json", import.meta.url), text);
