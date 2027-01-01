/** @prose
 * # Reading JSON
 *
 * A file's JSON, GitHub's answers, Cloudflare's and npm's are each checked where they come in, by a
 * reader that names the fields craftz uses. An answer without one throws there, naming the field,
 * as in `the run list[0].headSha is missing, not text`. Claimed with a cast, it would go on as
 * `undefined`, and fail later or read as no drift.
 *
 * A reader returns the value it was given, not a copy, so the keys it doesn't name stay. craftz
 * writes a `package.json` back, and that file holds keys of other tools. A key that may be left out
 * goes in `object`'s second argument, and one that may be `null` takes `orNull`.
 */
import { isRecord } from "./shape.ts";

/** Returns `value` where it's a `T`, and throws where it isn't. `at` says where it's from. */
export type Reader<T> = (value: unknown, at: string) => T;

/** What a reader returns. */
export type Read<R> = R extends Reader<infer T> ? T : never;

const kindOf = (value: unknown): string => {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
};

const wrong = (value: unknown, at: string, want: string): never => {
  throw new Error(`${at} is ${kindOf(value)}, not ${want}`);
};

// A reader from a look at the value, which throws unless the value is a `T`.
const reader =
  <T>(look: (value: unknown, at: string) => void): Reader<T> =>
  (value, at) => {
    look(value, at);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `look` throws on any other value
    return value as T;
  };

export const anything: Reader<unknown> = (value) => value;

export const text: Reader<string> = (value, at) =>
  typeof value === "string" ? value : wrong(value, at, "text");

export const number: Reader<number> = (value, at) =>
  typeof value === "number" ? value : wrong(value, at, "a number");

export const flag: Reader<boolean> = (value, at) =>
  typeof value === "boolean" ? value : wrong(value, at, "true or false");

export const orNull =
  <T>(read: Reader<T>): Reader<T | null> =>
  (value, at) =>
    value === null ? null : read(value, at);

export const listOf = <T>(read: Reader<T>): Reader<T[]> =>
  reader((value, at) => {
    if (!Array.isArray(value)) return wrong(value, at, "a list");
    for (const [i, it] of value.entries()) read(it, `${at}[${i}]`);
  });

/** An object whose keys are names, like a `package.json`'s `scripts`. */
export const recordOf = <T>(read: Reader<T>): Reader<Record<string, T>> =>
  reader((value, at) => {
    if (!isRecord(value)) return wrong(value, at, "an object");
    for (const [key, it] of Object.entries(value)) read(it, `${at}.${key}`);
  });

type Fields = Record<string, Reader<unknown>>;
type Held<F extends Fields> = { [K in keyof F]: Read<F[K]> };

/** An object with each of `fields`, and any of `optional` that it has. */
export const object = <F extends Fields, O extends Fields = Record<never, never>>(
  fields: F,
  optional?: O,
): Reader<Held<F> & Partial<Held<O>>> =>
  reader((value, at) => {
    if (!isRecord(value)) return wrong(value, at, "an object");
    for (const [key, read] of Object.entries(fields)) read(value[key], `${at}.${key}`);
    for (const [key, read] of Object.entries(optional ?? {}))
      if (value[key] !== undefined) read(value[key], `${at}.${key}`);
  });
