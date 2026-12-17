import { describe, expect, it } from 'vitest';
import { displayTitle, newestQualifyingEntry, parseFeed, qualifyingEntries } from '../src/feed.ts';
import { loadFixtureFeed } from '../src/fixtureEndpoint.ts';

const MODULE = '32506021000036107';

describe('feed parsing (U1)', () => {
  const entries = parseFeed(loadFixtureFeed());

  it('reads every entry with its category and content version', () => {
    expect(entries).toHaveLength(6);
    expect(entries.map((e) => e.category)).toContain('SCT_RF2_FULL');
  });

  it('qualifies only SNAPSHOT entries of the SCT-AU module', () => {
    const q = qualifyingEntries(entries, MODULE);
    expect(q.map((e) => e.contentItemVersion)).toEqual([
      'http://snomed.info/sct/32506021000036107/version/20261031',
      'http://snomed.info/sct/32506021000036107/version/20261130',
    ]);
  });

  it('picks the newest qualifying entry: one trigger per release', () => {
    const newest = newestQualifyingEntry(entries, MODULE)!;
    expect(newest.id).toBe('urn:uuid:00000000-0000-4000-8000-000020261130');
    expect(displayTitle(newest)).toBe('SNOMED CT-AU 30 November 2026');
  });

  it('returns nothing when no entry qualifies', () => {
    expect(newestQualifyingEntry(entries, '999')).toBeUndefined();
  });

  it('rejects a document that is not a feed', () => {
    expect(() => parseFeed('<html></html>')).toThrow(/Atom/);
  });
});
