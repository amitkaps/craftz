/** @prose
 * # The code health record
 *
 * What `codeHealth` in `craftz.config.ts` records of [health.ts](health.ts)'s measures, and how a
 * count found is held to it. The record only goes down.
 */
import { type Bands, MEASURES, type Measure, type Places, isRecord } from "./health.ts";

/** @prose
 * # Its shape
 *
 * `codeHealth` in `craftz.config.ts` holds each measure as its target and how many places are over
 * each band, like `functionLoc: { target: 50, over: { 50: 15, 100: 2 } }`, so the file says what
 * its numbers count. A band it doesn't list has none.
 *
 * The target is the measure's, written beside the counts measured against it. A count against
 * another target says nothing about this one, so the check fails it, and the fix records new
 * counts. A record from before the bands, with one count over the target, is counted again the
 * same way. The fix never raises a band's count, so a band it hadn't measured would stay failed.
 */
export type Entry = { target: number; over: Record<number, number>; unbanded?: true };

/** What a repository records, by measure. */
export type Recorded = Record<string, Entry>;

/** A record with nothing over any target, which a new repository starts with. */
export const NONE: Recorded = Object.fromEntries(
  MEASURES.map((it) => [it.name, { target: it.target, over: { [it.target]: 0 } }]),
);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

// Whether `band` is `target` or a doubling of it.
const isBand = (band: number, target: number): boolean => {
  let at = target;
  while (at < band) at *= 2;
  return at === band;
};

// One measure's entry, or why it isn't one.
function entryOf(measure: Measure, entry: unknown): Entry | string {
  const name = measure.name;
  const shape = `codeHealth.${name} isn't a target and a count over each band`;
  if (!isRecord(entry) || !isCount(entry["target"])) return shape;
  const target = entry["target"];
  // Only a count has a target of 0, and doubling 0 would never reach a band.
  if ((target === 0) === measure.sized) return shape;
  if (target === 0) {
    const over = entry["over"];
    if (!isRecord(over) || !Object.values(over).every(isCount)) return shape;
    const bands = Object.keys(over).filter((band) => band !== "0");
    if (bands.length)
      return `codeHealth.${name} counts over ${bands[0]}, which isn't its one band, 0`;
    return { target, over: { 0: Number(over["0"] ?? 0) } };
  }
  const over = entry["over"];
  if (isCount(over)) return { target, over: { [target]: over }, unbanded: true };
  if (!isRecord(over)) return shape;
  const counts: Record<number, number> = {};
  for (const [band, count] of Object.entries(over)) {
    if (!isCount(count)) return shape;
    if (!isBand(Number(band), target))
      return `codeHealth.${name} counts over ${band}, which isn't ${target} or a doubling of it`;
    counts[Number(band)] = count;
  }
  return { target, over: counts };
}

/** What `codeHealth` records, or the reason it can't be read. */
export function recorded(value: unknown): Recorded | string {
  if (value === undefined) return {};
  if (!isRecord(value)) return "codeHealth isn't an object of measures";
  const entries: Recorded = {};
  for (const [name, entry] of Object.entries(value)) {
    const measure = MEASURES.find((it) => it.name === name);
    if (!measure) return `codeHealth.${name} isn't a measure`;
    const read = entryOf(measure, entry);
    if (typeof read === "string") return read;
    entries[name] = read;
  }
  return entries;
}

// Each band found or recorded, lowest first.
const bandsOf = (found: Bands, was: Entry): number[] =>
  [...new Set([...Object.keys(found), ...Object.keys(was.over)].map(Number))].sort((a, b) => a - b);

/** Where each count differs from the record, in words, which is nothing when none does. */
export function healthDrift(places: Places, record: Recorded): string[] {
  return MEASURES.flatMap(({ name, target, words }) => {
    const found = places[name] ?? {};
    const was = record[name];
    if (was === undefined) {
      const count = found[target]?.length ?? 0;
      return [`records no count of ${words(target)}, which is ${count}: \`craftz fix\` records it`];
    }
    if (was.target !== target)
      return [
        `records ${name} against a target of ${was.target}, not ${target}: \`craftz fix\` records it again`,
      ];
    if (was.unbanded)
      return [
        `records ${name} as one count, not one for each doubling of ${target}: \`craftz fix\` records them`,
      ];
    return bandsOf(found, was).flatMap((band) => {
      const now = found[band] ?? [];
      const then = was.over[band] ?? 0;
      if (now.length > then)
        return [`has ${now.length} ${words(band)}, over the ${then} recorded: ${now.join(", ")}`];
      if (now.length < then)
        return [
          `has ${now.length} ${words(band)}, under the ${then} recorded: \`craftz fix\` lowers it`,
        ];
      return [];
    });
  });
}

/** The record with each count that's missing, measured against another target or gone down set
 *  to what's found. A count that went up stays, since a fix never raises it. A band past the
 *  target with none isn't written. */
export const lowered = (places: Places, record: Recorded): Recorded =>
  Object.fromEntries(
    MEASURES.map(({ name, target }) => {
      const found = places[name] ?? {};
      const was = record[name];
      const kept = was && was.target === target ? was : undefined;
      const over: Record<number, number> = {};
      for (const band of bandsOf(found, kept ?? { target, over: {} })) {
        const now = found[band]?.length ?? 0;
        // A record from before the bands counted only the target's band, so the others are new.
        const then = kept && !(kept.unbanded && band !== target) ? (kept.over[band] ?? 0) : now;
        const count = Math.min(now, then);
        if (count || band === target) over[band] = count;
      }
      return [name, { target, over }];
    }),
  );
