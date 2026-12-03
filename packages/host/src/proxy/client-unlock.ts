import { REFUSALS } from "@copypaste/core/refusals";
import { SiteUnlockRequest, type SiteUnlockResponse } from "@copypaste/protocol/api";
import * as v from "valibot";
import { LOCKED_HEADERS } from "./security-headers";
import { attemptUnlock } from "./unlock-pass";

const answer = (body: SiteUnlockResponse) => Response.json(body, { headers: LOCKED_HEADERS });

/**
 * The response to a client that isn't a browser asking for a pass (`SITE_UNLOCK_PATH`): the pass
 * for the right password (`attemptUnlock`), `locked: false` on a site with none (`password`
 * null), a 401 `sitePasswordWrong` for a wrong one, a 400 for a body that names none.
 */
export async function clientUnlock(request: Request, password: string | null): Promise<Response> {
  if (password === null) return answer({ locked: false });
  const asked = v.safeParse(SiteUnlockRequest, await request.json().catch(() => null));
  if (!asked.success) {
    return Response.json(
      { error: "Invalid site unlock request" },
      { status: 400, headers: LOCKED_HEADERS },
    );
  }
  const pass = await attemptUnlock(password, asked.output.password);
  if (pass === null) {
    const { status, error } = REFUSALS.sitePasswordWrong;
    return Response.json({ error, code: "sitePasswordWrong" }, { status, headers: LOCKED_HEADERS });
  }
  return answer({ locked: true, pass });
}
