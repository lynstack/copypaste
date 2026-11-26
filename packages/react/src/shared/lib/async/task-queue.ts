/**
 * Runs tasks at most `concurrency` at a time, in the order added. A task handles its own
 * failure; one that throws anyway still frees its slot.
 */
export function taskQueue(concurrency: number) {
  const waiting: { id: string; run: () => Promise<void> }[] = [];
  let running = 0;

  const pump = () => {
    while (running < concurrency) {
      const next = waiting.shift();
      if (!next) return;
      running++;
      void next
        .run()
        .catch(() => {})
        .finally(() => {
          running--;
          pump();
        });
    }
  };

  return {
    add(id: string, run: () => Promise<void>) {
      waiting.push({ id, run });
      pump();
    },
    /** Drops a task that hasn't started; one already running is the caller's to stop. */
    remove(id: string) {
      const at = waiting.findIndex((t) => t.id === id);
      if (at >= 0) waiting.splice(at, 1);
    },
    /** Drops every task that hasn't started. */
    clear() {
      waiting.length = 0;
    },
  };
}
