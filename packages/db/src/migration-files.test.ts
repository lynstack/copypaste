import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  changedReleasedMigrations,
  DOWN_MARKER,
  MIGRATION_FILES,
  migrationHash,
  migrationText,
  notAsReleased,
  RELEASED_MIGRATIONS,
  UP_MARKER,
  upPart,
  releasingEveryMigration,
} from "./migration-files.ts";

/** The down block every migration ends with: it refuses, as they only go forward. */
const FORWARD_ONLY = `${DOWN_MARKER}
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
`;

describe("the migration files", () => {
  it("are numbered in order from 0000, the stand-ins of Supabase's parts first", () => {
    expect(MIGRATION_FILES[0]).toBe("0000_supabase_stand_ins.sql");
    const numbers = MIGRATION_FILES.map((file) => Number(file.slice(0, 4)));
    expect(numbers).toEqual(numbers.map((_, at) => at));
  });

  it.each(MIGRATION_FILES)("%s goes forward only, in dbmate's format", (file) => {
    const text = migrationText(file);
    expect(text.startsWith(`${UP_MARKER}\n`)).toBe(true);
    expect(text.endsWith(`\n\n${FORWARD_ONLY}`)).toBe(true);
    expect(text.split(DOWN_MARKER)).toHaveLength(2);
  });
});

describe("upPart", () => {
  it("takes the text before the down block", () => {
    expect(upPart("x.sql", `${UP_MARKER}\nselect 1;\n\n${DOWN_MARKER}\nselect 2;\n`)).toBe(
      `${UP_MARKER}\nselect 1;\n`,
    );
  });

  it.each([
    ["no up marker first", `select 1;\n${DOWN_MARKER}\n`],
    ["no down block", `${UP_MARKER}\nselect 1;\n`],
  ])("refuses a file with %s, naming it", (_case, text) => {
    expect(() => upPart("0009_x.sql", text)).toThrow(
      `0009_x.sql must start with "${UP_MARKER}" and hold a "${DOWN_MARKER}" block`,
    );
  });
});

describe("the released migrations", () => {
  it("are each as a published release holds them (RELEASED_MIGRATIONS)", () => {
    expect(changedReleasedMigrations(RELEASED_MIGRATIONS)).toEqual([]);
  });
});

describe("changedReleasedMigrations", () => {
  const first = defined(MIGRATION_FILES[0]);
  const asReleased = migrationHash(migrationText(first));

  it.each([
    ["kept as released", { [first]: asReleased }, []],
    ["changed since", { [first]: migrationHash("-- another text") }, [first]],
    ["gone", { "0099_gone.sql": asReleased }, ["0099_gone.sql"]],
  ])("names a released migration %s by its file alone", (_case, released, changed) => {
    expect(changedReleasedMigrations(released)).toEqual(changed);
  });
});

describe("notAsReleased", () => {
  const first = defined(MIGRATION_FILES[0]);
  const last = defined(MIGRATION_FILES.at(-1));
  const asNow = (file: string) => migrationHash(migrationText(file));
  const everyOne = Object.fromEntries(MIGRATION_FILES.map((file) => [file, asNow(file)]));
  const { [last]: _left, ...allButLast } = everyOne;

  it.each([
    ["every migration as its file holds it", everyOne, []],
    [
      "all but one",
      allButLast,
      [`${last} is not in RELEASED_MIGRATIONS: add it with its hash, ${asNow(last)}`],
    ],
    [
      "one changed since",
      { ...everyOne, [first]: migrationHash("-- another text") },
      [`${first} is gone or changed since it was released`],
    ],
  ])("names what a release listing %s lacks", (_case, released, problems) => {
    expect(notAsReleased(released)).toEqual(problems);
  });
});

describe("releasingEveryMigration", () => {
  const first = defined(MIGRATION_FILES[0]);

  it("lists each migration, those not released yet too, as its file holds it", () => {
    const released = { [first]: migrationHash(migrationText(first)) };
    const every = releasingEveryMigration(released);
    expect(Object.keys(every)).toEqual(MIGRATION_FILES);
    expect(notAsReleased(every)).toEqual([]);
  });

  it("refuses to list a released migration again with its changed text, naming it", () => {
    const released = { [first]: migrationHash("-- another text"), "0099_gone.sql": "" };
    expect(() => releasingEveryMigration(released)).toThrow(
      `Gone or changed since released: ${first}, 0099_gone.sql`,
    );
  });
});
