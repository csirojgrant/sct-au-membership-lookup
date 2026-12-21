// Searching the members of one set, entirely in the browser. Pure.
import type { Member } from '../../harvester/src/model.ts';

export interface MemberIndex {
  members: Member[];
  /** Lower-cased display terms, in the same order as `members`. */
  lower: string[];
  /** Member positions sorted by display term. */
  order: number[];
}

export function indexMembers(members: Member[]): MemberIndex {
  const lower = members.map((m) => m[1].toLowerCase());
  const order = members.map((_, i) => i).sort((a, b) => (lower[a]! < lower[b]! ? -1 : lower[a]! > lower[b]! ? 1 : 0));
  return { members, lower, order };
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
 * - Digits: members whose SCTID contains those digits.
 * - Text: members whose name has a word starting with each word typed, shortest names first.
 */
export function searchMembers(ix: MemberIndex, query: string): number[] {
  const q = query.trim().toLowerCase();
  if (q === '') return ix.order;
  if (/^[0-9\s]+$/.test(q)) {
    const digits = q.replace(/\s+/g, '');
    return ix.order.filter((i) => ix.members[i]![0].includes(digits));
  }
  const tokens = q.split(/\s+/);
  return ix.order
    .filter((i) => tokens.every((t) => startsWord(ix.lower[i]!, t)))
    .sort((a, b) => ix.lower[a]!.length - ix.lower[b]!.length); // stable: ties stay in name order
}
