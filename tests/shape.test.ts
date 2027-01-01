/** @prose
 * # What an unknown value holds, tested
 *
 * The words of whatever was thrown, and a gap in a list, which the oxc parser gives as `null`.
 */
import { expect, test } from "vite-plus/test";
import { nodes, parsed, within } from "../src/config.ts";
import { departuresIn } from "../src/departures.ts";
import { textIn, valueIn, whyInShort, whyOf } from "../src/shape.ts";

test("whatever was thrown has words, an error or not", () => {
  expect(whyOf(new Error("one\ntwo"))).toBe("one\ntwo");
  expect(whyInShort(new Error("one\ntwo"))).toBe("one");
  expect(whyOf("a string")).toBe("a string");
  expect(whyOf(undefined)).toBe("undefined");
});

test("a field is read only where the value has it, and text only where it's text", () => {
  const failed = Object.assign(new Error("failed"), { stdout: "said", status: 1 });
  expect(textIn(failed, "stdout")).toBe("said");
  expect(textIn(failed, "status")).toBe("");
  expect(valueIn(failed, "status")).toBe(1);
  expect(valueIn(null, "status")).toBeUndefined();
});

test("a gap in a list is no node, and a departure holding one can't be read", () => {
  const program = parsed("export default [1, , 2];")!;
  const list = within(program).find((it) => it.type === "ArrayExpression")!;
  expect(list["elements"]).toHaveLength(3);
  expect(nodes(list["elements"])).toHaveLength(2);
  expect(departuresIn("export default { codeHealth: { bands: [1, , 2] } };")).toMatch(
    "isn't written out",
  );
});
