import { resolve } from 'path';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// Takes PG_BIN from .env.local when the shell does not set it. Only PG_ names are read.
process.env.PG_BIN ||= loadEnv('test', __dirname, 'PG_').PG_BIN;

/** Tests that need a real PostgreSQL with several connections (spec 009, research R9). */
export default defineConfig({
  root: resolve(__dirname),
  test: {
    include: ['tests/concurrency/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
