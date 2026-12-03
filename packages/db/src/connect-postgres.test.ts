import { expect, it } from "vitest";
import { connectionOptions, connectPostgres, postgresDb } from "./connect-postgres.ts";

it("sends each call through its pool, which `end` closes for good", async () => {
  // Nothing listens on port 1: a closed pool refuses before it would ever connect.
  const { driver, end } = connectPostgres({ url: "postgres://127.0.0.1:1/copypaste" });
  await end();
  await expect(
    driver.call("find_and_renew_clip", { p_slug: "x", p_write_proof_hashes: [] }),
  ).rejects.toMatchObject({
    name: "DbError",
    code: "CONNECTION_ENDED",
  });
});

it.each([
  ["session", { role: "service_role", TimeZone: "UTC" }, true],
  // Neither a role set at connect nor a prepared statement outlives a transaction there.
  ["transaction", { TimeZone: "UTC" }, false],
] as const)("connects behind a %s pooler with %j, prepared: %s", (pooler, connection, prepare) => {
  expect(connectionOptions({ poolMax: 7, pooler })).toMatchObject({
    max: 7,
    prepare,
    connection,
  });
  expect(connectionOptions({ poolMax: 7, pooler }).connection).toStrictEqual(connection);
});

it("gives a server the driver on a pool to the Postgres at its URL", async () => {
  // Nothing listens on port 1: the call reaches it, and is refused there.
  const driver = postgresDb({ url: "postgres://127.0.0.1:1/copypaste" });
  await expect(
    driver.call("find_and_renew_clip", { p_slug: "x", p_write_proof_hashes: [] }),
  ).rejects.toMatchObject({
    name: "DbError",
    code: "ECONNREFUSED",
    message: "connect ECONNREFUSED 127.0.0.1:1",
  });
});
