import { describe, expect, it } from 'vitest';
import type { Member, SetRecord } from '../src/model.ts';
import { stemOf, versionInfo } from '../src/versions.ts';
import { indexMembers, searchMembers } from '../../web/src/subsetSearch.ts';

const VS = 'https://healthterminologies.gov.au/fhir/ValueSet/';
const vs = (k: number, slug: string, version: string): SetRecord => ({ k, kind: 'valueset', url: VS + slug, version, title: slug, status: 'active', total: 1, sct: 1 });

describe('Version Note', () => {
  const sets: SetRecord[] = [
    { k: 0, kind: 'refset', id: '1050951000168102', title: 'Schedule 8 medications reference set', total: 1, sct: 1 },
    vs(1, 'australian-vaccine-2', '2.0.1'),
    vs(2, 'australian-vaccine-1', '1.0.2'),
    vs(3, 'reason-vaccine-not-administered-3', '3.0.0'),
    vs(4, 'reason-vaccine-not-administered-1', '1.0.0'),
    vs(5, 'reason-vaccine-not-administered-2', '2.0.0'),
    vs(6, 'australian-medication-1', '1.0.2'),
    vs(7, 'thing-10', '10.0.0'),
    vs(8, 'thing-9', '9.0.0'),
  ];
  const info = versionInfo(sets);
  const note = (k: number) => info.get(k)?.note;

  it('splits a canonical URL into stem and generation', () => {
    expect(stemOf(`${VS}australian-vaccine-2`)).toEqual({ stem: `${VS}australian-vaccine`, generation: 2 });
    expect(stemOf('http://example.org/no-generation')).toEqual({ stem: 'http://example.org/no-generation', generation: 0 });
  });

  it('of two generations, the first has a later version and the second is current', () => {
    expect(note(2)).toBe('Later version exists');
    expect(note(1)).toBe('Current version');
    expect(info.get(2)!.family.map((s) => s.k)).toEqual([2, 1]); // oldest first
  });

  it('of three generations, the first two have a later version and the third is current', () => {
    expect([note(4), note(5), note(3)]).toEqual(['Later version exists', 'Later version exists', 'Current version']);
    expect(info.get(5)!.family.map((s) => s.k)).toEqual([4, 5, 3]);
  });

  it('a ValueSet with no other generation is current, and refsets get no note', () => {
    expect(note(6)).toBe('Current version');
    expect(info.get(6)!.family).toHaveLength(1);
    expect(info.has(0)).toBe(false);
  });

  it('orders generations numerically', () => {
    expect(note(8)).toBe('Later version exists');
    expect(note(7)).toBe('Current version');
  });
});

describe('search within a subset', () => {
  const members: Member[] = [
    ['933477721000036102', 'Oxycodone (WGR) 5 mg tablet', 0],
    ['21821011000036104', 'Oxycodone', 0],
    ['1001841000168107', 'Amlodipine/Atorvastatin 10/80 (Apotex) tablet, 30', 0],
    ['387458008', 'Aspirin', 1],
    ['79115011000036100', 'Paracetamol + codeine', 0],
  ];
  const ix = indexMembers(members);
  const names = (q: string) => searchMembers(ix, q).map((i) => members[i]![1]);

  it('a blank search returns every member, by name', () => {
    expect(names('')).toEqual(['Amlodipine/Atorvastatin 10/80 (Apotex) tablet, 30', 'Aspirin', 'Oxycodone', 'Oxycodone (WGR) 5 mg tablet', 'Paracetamol + codeine']);
    expect(names('   ')).toHaveLength(5);
  });

  it('text matches the start of words, in any order, shortest name first', () => {
    expect(names('oxy')).toEqual(['Oxycodone', 'Oxycodone (WGR) 5 mg tablet']);
    expect(names('tablet oxy')).toEqual(['Oxycodone (WGR) 5 mg tablet']);
    expect(names('atorva')).toEqual(['Amlodipine/Atorvastatin 10/80 (Apotex) tablet, 30']);
    expect(names('WGR')).toEqual(['Oxycodone (WGR) 5 mg tablet']);
    expect(names('codone')).toEqual([]); // not the start of a word
  });

  it('digits match SCTIDs', () => {
    expect(names('933477721000036102')).toEqual(['Oxycodone (WGR) 5 mg tablet']);
    expect(names('1000036')).toEqual(['Oxycodone', 'Oxycodone (WGR) 5 mg tablet', 'Paracetamol + codeine']);
    expect(names('999999')).toEqual([]);
  });

  it('finds codes from any code system, by code or by name', () => {
    const AIR = 'https://www.humanservices.gov.au/organisations/health-professionals/enablers/air-vaccine-code-formats';
    const mixed: Member[] = [
      ['BCG', 'BCG vaccine', 0, AIR],
      ['BEXO', 'Bexsero', 0, AIR],
      ['59411000168102', 'Oncotice BCG', 0],
      ['B', 'Something else', 0, AIR],
    ];
    const mx = indexMembers(mixed);
    const codes = (q: string) => searchMembers(mx, q).map((i) => mixed[i]![0]);
    expect(codes('bcg')).toEqual(['BCG', '59411000168102']); // the code itself first, then names
    expect(codes('be')).toEqual(['BEXO']);
    expect(codes('b')).toEqual(['B', 'BCG', 'BEXO', '59411000168102']);
    expect(codes('bexsero')).toEqual(['BEXO']);
    expect(codes('5941')).toEqual(['59411000168102']);
  });
});
