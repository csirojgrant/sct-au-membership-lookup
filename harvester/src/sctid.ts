// SCTID validation (requirement L1). Pure; shared by the harvester and the web page.

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
] as const;

const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
] as const;

/** True when the last digit of `digits` is a correct Verhoeff check digit. */
export function verhoeffValid(digits: string): boolean {
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = digits.charCodeAt(digits.length - 1 - i) - 48;
    c = D[c]![P[i % 8]![digit]!]!;
  }
  return c === 0;
}

export type SctidError = 'empty' | 'not-digits' | 'length' | 'leading-zero' | 'check-digit' | 'not-concept';

export type SctidResult = { ok: true; sctid: string } | { ok: false; error: SctidError; message: string };

const PARTITION_NAMES: Record<string, string> = {
  '01': 'a description',
  '11': 'a description',
  '02': 'a relationship',
  '12': 'a relationship',
};

/** Validates user input as a concept SCTID. Surrounding whitespace is ignored. */
export function validateSctid(input: string): SctidResult {
  const s = input.trim();
  const fail = (error: SctidError, message: string): SctidResult => ({ ok: false, error, message });

  if (s === '') return fail('empty', 'Enter an SCTID.');
  if (!/^[0-9]+$/.test(s)) return fail('not-digits', 'An SCTID contains digits only.');
  if (s.length < 6 || s.length > 18) {
    return fail('length', `An SCTID has 6 to 18 digits. This one has ${s.length}.`);
  }
  if (s.startsWith('0')) return fail('leading-zero', 'An SCTID cannot start with 0.');
  if (!verhoeffValid(s)) {
    return fail('check-digit', 'Invalid check digit. This is not a valid SCTID; check it for a typing error.');
  }
  const partition = s.slice(-3, -1);
  if (partition !== '00' && partition !== '10') {
    const what = PARTITION_NAMES[partition];
    return fail(
      'not-concept',
      what
        ? `This is ${what} identifier, not a concept identifier. Enter a concept SCTID.`
        : 'This is not a concept identifier. Enter a concept SCTID.',
    );
  }
  return { ok: true, sctid: s };
}
