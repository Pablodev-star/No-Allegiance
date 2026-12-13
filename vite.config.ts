import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// The game is deployed to GitHub Pages under /<repo>/; locally it runs from /.
const base = process.env.GITHUB_PAGES === 'true' ? '/No-Allegiance/' : '/';

export default defineConfig({
  base,
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
});
