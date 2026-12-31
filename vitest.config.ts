import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    reporters: process.env.CI ? ['default', 'junit', 'github-actions'] : ['default'],
    outputFile: { junit: 'reports/unit.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'lcov'],
      thresholds: { lines: 60, statements: 60, functions: 60, branches: 50 },
    },
  },
});
