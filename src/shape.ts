/** @prose
 * # What an unknown value holds
 *
 * A caught error, a parsed file and an API's answer are all `unknown` until something looks. These
 * look, so what reads the value after them is checked rather than claimed with a cast.
 *
 * JavaScript can throw anything, so a caught error may have no `message`. `whyOf` gives its words
 * either way. `textIn` reads what a failed command printed, which Node sets on the error.
 */

/** Whether a value is an object with keys, and not a list. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What an error says, or whatever was thrown, as text. */
export const whyOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The first line of what an error says. */
export const whyInShort = (error: unknown): string => whyOf(error).split("\n")[0] ?? "";

/** The value at `key`, where `value` is an object, like an error's `code` or `status`. */
export const valueIn = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined;

/** The text at `key`, like a failed command's `stdout`, or `""` where there's none. */
export const textIn = (value: unknown, key: string): string => {
  const text = valueIn(value, key);
  return typeof text === "string" ? text : "";
};
