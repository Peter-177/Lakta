import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
// @ts-ignore — suppress native configLoader warning
process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING = 'true';

export default defineConfig({
  root: resolve(__dirname),
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    // e2e runs under Playwright; concurrency needs a real PostgreSQL (`npm run test:db`).
    exclude: [...configDefaults.exclude, 'tests/e2e/**', 'tests/concurrency/**'],
    fileParallelism: false,
    maxWorkers: 1,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
