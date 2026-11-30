import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset URLs so the static build works from any sub-path (e.g. GitHub Pages).
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
  test: {
    // Engine and modes tests run in plain Node; platform tests opt in to happy-dom per file.
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['src/engine/**/*.ts', 'src/modes/**/*.ts'],
      reporter: ['text', 'text-summary'],
      thresholds: {
        lines: 90,
      },
    },
  },
});
