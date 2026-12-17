import { describe, expect, it } from 'vitest';
import { shardOfSync } from '../src/buildIndex.ts';
import { allShards, shardOf } from '../src/shard.ts';
import { validateSctid, verhoeffValid } from '../src/sctid.ts';

describe('validateSctid (L1)', () => {
  it.each(['933477721000036102', '1050951000168102', '929360031000036100', '446609009', '138875005', ' 22298006 '])(
    'accepts concept id %s',
    (id) => {
      expect(validateSctid(id)).toEqual({ ok: true, sctid: id.trim() });
    },
  );

  it('AT-2: rejects a changed last digit as an invalid check digit', () => {
    const r = validateSctid('933477721000036103');
    expect(r).toMatchObject({ ok: false, error: 'check-digit' });
  });

  it('AT-3: rejects letters, empty input and 19 digits', () => {
    expect(validateSctid('abc')).toMatchObject({ ok: false, error: 'not-digits' });
    expect(validateSctid('')).toMatchObject({ ok: false, error: 'empty' });
    expect(validateSctid('   ')).toMatchObject({ ok: false, error: 'empty' });
    expect(validateSctid('9334777210000361020')).toMatchObject({ ok: false, error: 'length' });
    expect(validateSctid('12345')).toMatchObject({ ok: false, error: 'length' });
  });

  it('rejects valid identifiers that are not concepts', () => {
    // Build a description id (partition 01) with a correct check digit.
    const valid = Array.from({ length: 10 }, (_, d) => `7547860${'01'}${d}`).filter(verhoeffValid);
    expect(valid).toHaveLength(1);
    expect(validateSctid(valid[0]!)).toMatchObject({ ok: false, error: 'not-concept' });
  });

  it('rejects a leading zero', () => {
    expect(validateSctid('022298006')).toMatchObject({ ok: false, error: 'leading-zero' });
  });
});

describe('sharding', () => {
  it('uses the first two hex characters of SHA-1(SCTID)', async () => {
    // SHA-1("933477721000036102") computed independently with node:crypto in shardOfSync
    for (const id of ['933477721000036102', '138875005', '22298006']) {
      expect(await shardOf(id)).toBe(shardOfSync(id));
      expect(await shardOf(id)).toMatch(/^[0-9a-f]{2}$/);
    }
    // sha1("abc") = a9993e36...
    expect(await shardOf('abc')).toBe('a9');
  });

  it('has 256 shards', () => {
    expect(allShards()).toHaveLength(256);
    expect(new Set(allShards()).size).toBe(256);
  });
});
