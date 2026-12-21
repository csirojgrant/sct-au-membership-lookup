// Searching the members of one set, entirely in the browser. Pure. The code system plays no part in matching.
import type { Member } from '../../harvester/src/model.ts';

export interface MemberIndex {
  members: Member[];
  /** Lower-cased display terms, in the same order as `members`. */
  lower: string[];
  /** Lower-cased codes, in the same order as `members`. */
  codes: string[];
  /** Member positions sorted by display term. */
  order: number[];
}

export function indexMembers(members: Member[]): MemberIndex {
  const lower = members.map((m) => m[1].toLowerCase());
  const codes = members.map((m) => m[0].toLowerCase());
  const order = members.map((_, i) => i).sort((a, b) => (lower[a]! < lower[b]! ? -1 : lower[a]! > lower[b]! ? 1 : 0));
  return { members, lower, codes, order };
}

const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** True when `token` starts a word somewhere in `text`. */
function startsWord(text: string, token: string): boolean {
  for (let i = text.indexOf(token); i !== -1; i = text.indexOf(token, i + 1)) {
    if (i === 0 || !isWordChar(text[i - 1])) return true;
  }
  return false;
}

/**
 * Positions of the members matching `query`.
 * - Blank: every member, by name.
 * - Digits: members whose code contains those digits.
 * - Text: members whose code starts with the text, then members whose name has a word starting with
 *   each word typed, shortest names first. An exact code comes first.
 */
export function searchMembers(ix: MemberIndex, query: string): number[] {
  const q = query.trim().toLowerCase();
  if (q === '') return ix.order;
  if (/^[0-9\s]+$/.test(q)) {
    const digits = q.replace(/\s+/g, '');
    return ix.order.filter((i) => ix.codes[i]!.includes(digits));
  }
  const tokens = q.split(/\s+/);
  const byCode = tokens.length === 1 ? ix.order.filter((i) => ix.codes[i]!.startsWith(q)).sort((a, b) => ix.codes[a]!.length - ix.codes[b]!.length) : [];
  const seen = new Set(byCode);
  const byName = ix.order
    .filter((i) => !seen.has(i) && tokens.every((t) => startsWord(ix.lower[i]!, t)))
    .sort((a, b) => ix.lower[a]!.length - ix.lower[b]!.length); // stable: ties stay in name order
  return [...byCode, ...byName];
}
