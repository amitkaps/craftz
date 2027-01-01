/** @prose
 * # The limit's tests
 *
 * No more than the limit run at once, every job runs, and one that fails gives its place up.
 */
import { expect, test } from "vite-plus/test";
import { atMost } from "../src/side.ts";

test("no more than the limit run at once, and each answers its own caller", async () => {
  const limited = atMost(3);
  let running = 0;
  let most = 0;
  const job = (n: number) => async (): Promise<number> => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setImmediate(resolve));
    running--;
    return n;
  };
  const all = Array.from({ length: 10 }, (_, n) => n);
  expect(await Promise.all(all.map((n) => limited(job(n))))).toEqual(all);
  expect(most).toBe(3);
});

test("a job that fails gives its place to the next", async () => {
  const limited = atMost(1);
  const failed = limited(() => Promise.reject(new Error("refused")));
  const next = limited(() => Promise.resolve("read"));
  await expect(failed).rejects.toThrow("refused");
  expect(await next).toBe("read");
});
