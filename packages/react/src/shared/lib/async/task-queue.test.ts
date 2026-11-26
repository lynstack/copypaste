import { describe, expect, it } from "vitest";
import { taskQueue } from "./task-queue";

function gatedTasks() {
  const started: string[] = [];
  const finish = new Map<string, (fail?: boolean) => void>();
  const task = (id: string) => () =>
    new Promise<void>((resolve, reject) => {
      started.push(id);
      finish.set(id, (fail) => (fail ? reject(new Error(id)) : resolve()));
    });
  return { started, finish, task };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("taskQueue", () => {
  it("runs a few at a time, starting the next as one ends, in order", async () => {
    const { started, finish, task } = gatedTasks();
    const queue = taskQueue(2);
    for (const id of ["a", "b", "c", "d"]) queue.add(id, task(id));
    expect(started).toEqual(["a", "b"]);
    finish.get("b")?.();
    await tick();
    expect(started).toEqual(["a", "b", "c"]);
  });

  it("frees the slot of a task that throws", async () => {
    const { started, finish, task } = gatedTasks();
    const queue = taskQueue(1);
    queue.add("a", task("a"));
    queue.add("b", task("b"));
    finish.get("a")?.(true);
    await tick();
    expect(started).toEqual(["a", "b"]);
  });

  it("drops tasks removed or cleared before they start", async () => {
    const { started, finish, task } = gatedTasks();
    const queue = taskQueue(1);
    for (const id of ["a", "b", "c", "d"]) queue.add(id, task(id));
    queue.remove("b");
    queue.remove("a"); // already running: left to the caller
    finish.get("a")?.();
    await tick();
    expect(started).toEqual(["a", "c"]);
    queue.clear();
    finish.get("c")?.();
    await tick();
    expect(started).toEqual(["a", "c"]);
  });
});
