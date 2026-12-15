import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    testTimeout: 120000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/core/**/*.ts', 'src/state/**/*.ts', 'src/workers/client.ts'],
      exclude: ['src/core/types.ts'],
      thresholds: {
        'src/core/**/*.ts': {
          statements: 85,
          branches: 70,
          functions: 90,
          lines: 85
        }
      }
    }
  }
});
