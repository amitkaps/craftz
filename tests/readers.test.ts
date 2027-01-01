/** @prose
 * # The readers' tests
 *
 * A reader passes a value that holds what it names, keeps the keys it doesn't name, and says where
 * any other value goes wrong.
 */
import { expect, test } from "vite-plus/test";
import { flag, listOf, number, object, orNull, recordOf, text } from "../src/readers.ts";

const RUNS = listOf(object({ id: number, sha: text }, { draft: flag, ended: orNull(text) }));

test("a value that holds what's named comes back itself, with the keys nobody named", () => {
  const value = [{ id: 1, sha: "a", ended: null, other: { kept: true } }];
  expect(RUNS(value, "the runs")).toBe(value);
  expect(value).toEqual([{ id: 1, sha: "a", ended: null, other: { kept: true } }]);
});

test("a value that doesn't says which field, where, and what's there", () => {
  expect(() => RUNS([{ id: 1, sha: "a" }, { id: 2 }], "the runs")).toThrow(
    "the runs[1].sha is missing, not text",
  );
  expect(() => RUNS([{ id: "1", sha: "a" }], "the runs")).toThrow(
    "the runs[0].id is a string, not a number",
  );
  expect(() => RUNS({ message: "Not Found" }, "the runs")).toThrow(
    "the runs is an object, not a list",
  );
  expect(() => recordOf(text)({ a: null }, "the scripts")).toThrow(
    "the scripts.a is null, not text",
  );
});

test("a key that may be left out is still checked where it's there", () => {
  expect(() => RUNS([{ id: 1, sha: "a", draft: null }], "the runs")).toThrow(
    "the runs[0].draft is null, not true or false",
  );
});
