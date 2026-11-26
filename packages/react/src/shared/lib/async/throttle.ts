/**
 * Runs `task` once a delay after it is first scheduled, however often it is scheduled meanwhile;
 * `task` reads the latest state itself when it runs.
 */
export function throttle(task: () => unknown) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    /** Schedules a run `delayMs` from now, unless one is already scheduled. */
    schedule(delayMs: number) {
      timer ??= setTimeout(() => {
        timer = null;
        void task();
      }, delayMs);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
