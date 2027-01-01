/** @prose
 * # Side by side, a few at a time
 *
 * Reads that don't depend on each other run side by side, up to a limit. GitHub refuses too many at
 * once, whatever the hour's count of them, so the rest wait their turn.
 */

/** Runs each job it's given at once while fewer than `most` are running, and in turn after that. */
export function atMost(most: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (job) => {
    // A job that ends hands its place to the next one waiting, so the count stays as it is.
    if (running < most) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
