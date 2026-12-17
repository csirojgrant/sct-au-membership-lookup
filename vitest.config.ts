import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['harvester/test/**/*.test.ts'],
    testTimeout: 30_000, // the whole-run tests write 256 shard files each
  },
});
