import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
    testTimeout: 15000,
    hookTimeout: 15000
  },
  resolve: {
    alias: {
      '@srt/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@srt/config': path.resolve(__dirname, 'packages/config/src/index.ts'),
      '@srt/validation': path.resolve(__dirname, 'packages/validation/src/index.ts'),
      '@srt/database': path.resolve(__dirname, 'packages/database/src/index.ts')
    }
  }
});
