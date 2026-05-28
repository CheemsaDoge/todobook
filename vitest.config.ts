import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/core/src/**/*.test.ts', 'apps/ui/src/**/*.test.ts', 'apps/desktop-shell/src/**/*.test.ts'],
    environment: 'node'
  }
});
