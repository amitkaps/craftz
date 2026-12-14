/** @prose
 * # A tool's messages
 *
 * Some tools say a number only in a sentence, like oxlint's `File has too many lines (420).`, with
 * no field of its own. Such a sentence is read with its grammar, written as a template like
 * `File has too many lines ({value}).`, and never searched for a number.
 *
 * A template is text with slots in braces. `{name}` is any text, as a rule names the function it
 * found. Any other slot is a whole number. A message reads only where it's the template exactly,
 * so a tool that rewords one fails the read, rather than give a number from the wrong place.
 */

type Part = { text: string } | { slot: string };

// The template's text and slots, in order.
function partsOf(template: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  while (at < template.length) {
    const open = template.indexOf("{", at);
    const close = open < 0 ? -1 : template.indexOf("}", open);
    if (open < 0 || close < 0) {
      parts.push({ text: template.slice(at) });
      break;
    }
    if (open > at) parts.push({ text: template.slice(at, open) });
    parts.push({ slot: template.slice(open + 1, close) });
    at = close + 1;
  }
  return parts;
}

const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= "0" && char <= "9";

// Where the slot at `at` ends: the next part's text for a name, past the digits for a number.
function slotEnd(message: string, at: number, slot: string, next: Part | undefined): number {
  if (slot === "name") {
    if (!next || !("text" in next)) return message.length;
    return message.indexOf(next.text, at + 1);
  }
  let end = at;
  while (isDigit(message[end])) end += 1;
  return end > at ? end : -1;
}

/** Each slot `message` fills in `template`, by name, or `undefined` where the message isn't the
 *  template. A number's slot holds its number. */
export function slotsOf(
  template: string,
  message: string,
): Record<string, string | number> | undefined {
  const parts = partsOf(template);
  const slots: Record<string, string | number> = {};
  let at = 0;
  for (const [index, part] of parts.entries()) {
    if ("text" in part) {
      if (!message.startsWith(part.text, at)) return undefined;
      at += part.text.length;
      continue;
    }
    const end = slotEnd(message, at, part.slot, parts[index + 1]);
    if (end < 0) return undefined;
    const value = message.slice(at, end);
    slots[part.slot] = part.slot === "name" ? value : Number(value);
    at = end;
  }
  return at === message.length ? slots : undefined;
}
