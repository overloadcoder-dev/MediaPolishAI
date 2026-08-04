import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'jsdom',
    pool: 'threads',
    isolate: false,
    fileParallelism: false,
    maxWorkers: 1,
    coverage: { provider: 'v8', reporter: ['text', 'html'] },
  },
});
