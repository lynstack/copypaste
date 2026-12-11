import { afterAll, beforeAll, describe } from "vitest";
import { describeAdmission } from "./admission.ts";
import { describeBudget } from "./budget.ts";
import { describeChannels } from "./channels.ts";
import { describeEdges } from "./edges.ts";
import type { RealtimeServerUnderTest, RunningServer } from "./harness.ts";
import { describePresence } from "./presence.ts";

export { newServerSecrets } from "./harness.ts";
export type { RealtimeServerUnderTest, RunningServer };

/**
 * What every realtime server speaking the `copypaste` protocol must do, whatever it is written
 * in, run on `subject` from outside, over its websocket and HTTP alone: which channels a token
 * admits, what members hear, presence, heartbeats, tokens, bad frames, what one connection may
 * send and the announcement API.
 * `subject.start` runs once for the whole suite, whose tests share the server on clips of their
 * own.
 */
export function describeRealtimeServer(subject: RealtimeServerUnderTest): void {
  describe(`the copypaste realtime protocol on ${subject.name}`, () => {
    let running: Awaited<ReturnType<RealtimeServerUnderTest["start"]>> | null = null;
    beforeAll(async () => {
      running = await subject.start();
    });
    afterAll(() => running?.close());
    const server = (): RunningServer => {
      if (running === null) throw new Error(`${subject.name} has not started`);
      return running;
    };
    describeAdmission(server);
    describeChannels(server);
    describePresence(server);
    describeEdges(server);
    describeBudget(server);
  });
}
