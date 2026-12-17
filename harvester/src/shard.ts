// Index sharding: the shard is the first two hex characters of SHA-1(SCTID), giving 256 shards.
// Uses WebCrypto so the same code runs in the browser and in Node 22.

export const SHARD_COUNT = 256;

export async function shardOf(sctid: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(sctid));
  return new Uint8Array(digest)[0]!.toString(16).padStart(2, '0');
}

export function allShards(): string[] {
  return Array.from({ length: SHARD_COUNT }, (_, i) => i.toString(16).padStart(2, '0'));
}
