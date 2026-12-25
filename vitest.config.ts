import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tv-engine/tests/**/*.test.ts', 'tv-studio/tests/**/*.test.ts'],
  },
});
