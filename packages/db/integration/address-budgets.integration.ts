import { describe, expect, it } from "vitest";
import { makeClip, session, sql, waitsOnLock, type Session } from "./live-db.ts";

/**
 * The lock a spend from an address's budget takes against another of the same address, as
 * ./row-locks.integration.ts checks a clip's: a session holds the first transaction open, the
 * test sees the second wait on its row, commits the first, and checks what the second decided.
 */

/** An address of documentation's range no other test spends from: its last part is random. */
const anAddress = () => `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}::1`;

/** Appends five bytes to the clip from `address`, held to `limit` bytes a day: its status. */
const append = (run: Session["run"], clipId: string, address: string, limit: number) =>
  run<{ r: { status: string } }[]>`
    select copypaste.append_clip_update_as_authorized(
      ${clipId}, false, null, 1, '12345', 500, 100000,
      p_address => ${address}, p_address_bytes => ${limit}
    ) as r`.then(([row]) => row?.r.status);

describe("spend_address_budget", () => {
  it("two writes of one address to two clips never both pass its budget", async () => {
    // Each takes its own clip's lock: only the address's row orders them.
    const [one, other] = [await makeClip(), await makeClip()];
    const address = anAddress();
    const first = await session();
    const second = await session();
    expect(await append(first.run, one, address, 5)).toBe("ok");
    const waiting = append(second.run, other, address, 5).catch(
      (err: { hint?: string }) => err.hint,
    );
    await waitsOnLock(second.pid, waiting);
    await first.commit();
    expect(await waiting).toBe("addressBudgetSpent");
    await second.rollback();
    const [updates] = await sql<{ n: number }[]>`
      select count(*)::int as n from copypaste.clip_updates where clip_id = ${other}`;
    expect(updates?.n).toBe(0);
  });

  it("gives back what a write spent when its transaction is undone", async () => {
    const clipId = await makeClip();
    const address = anAddress();
    const first = await session();
    expect(await append(first.run, clipId, address, 5)).toBe("ok");
    await first.rollback();
    const again = await session();
    expect(await append(again.run, clipId, address, 5)).toBe("ok");
    await again.commit();
  });

  it("two writes of two addresses wait for neither", async () => {
    const [one, other] = [await makeClip(), await makeClip()];
    const first = await session();
    const second = await session();
    expect(await append(first.run, one, anAddress(), 5)).toBe("ok");
    expect(await append(second.run, other, anAddress(), 5)).toBe("ok");
    await first.commit();
    await second.commit();
  });
});
