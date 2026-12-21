import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Relative base so the site works under any GitHub Pages path or custom domain.
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        subset: resolve(import.meta.dirname, 'subset.html'),
        about: resolve(import.meta.dirname, 'about.html'),
      },
    },
  },
  // The page shares SCTID validation and sharding code with the harvester.
  server: { fs: { allow: ['..'] } },
});
