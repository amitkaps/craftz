/** @prose
 * # The messages test
 *
 * Holds [messages.ts](../src/messages.ts) to reading a message only where it's its template
 * exactly, so a reworded one fails rather than give a number from the wrong place.
 */
import { expect, test } from "vite-plus/test";
import { slotsOf } from "../src/messages.ts";

const PARAMS = "{name} has too many parameters ({value}). Maximum allowed is {max}.";

test("a message reads as its template's slots, a name as text and the rest as numbers", () => {
  expect(
    slotsOf(PARAMS, "Function 'f' has too many parameters (5). Maximum allowed is 4."),
  ).toEqual({ name: "Function 'f'", value: 5, max: 4 });
  expect(slotsOf("File has too many lines ({value}).", "File has too many lines (301).")).toEqual({
    value: 301,
  });
});

test("a message that isn't its template exactly reads as nothing", () => {
  const read = (message: string) => slotsOf(PARAMS, message);
  // Reworded, cut short, run on, with no name, or a number that isn't a whole one.
  expect(read("Function has too many params (5). Maximum allowed is 4.")).toBe(undefined);
  expect(read("Function has too many parameters (5).")).toBe(undefined);
  expect(read("Function has too many parameters (5). Maximum allowed is 4. Split it.")).toBe(
    undefined,
  );
  expect(read(" has too many parameters (5). Maximum allowed is 4.")).toBe(undefined);
  expect(read("Function has too many parameters (five). Maximum allowed is 4.")).toBe(undefined);
  expect(read("Function has too many parameters (-5). Maximum allowed is 4.")).toBe(undefined);
  expect(read("Function has too many parameters (5.5). Maximum allowed is 4.")).toBe(undefined);
});
