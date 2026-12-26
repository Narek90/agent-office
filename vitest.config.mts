import { defineConfig } from 'vitest/config';

// The computers of GitHub can be many times slower than this one. A passing test does not wait any longer because of it.
export default defineConfig({ test: { include: ['test/unit/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000, expect: { poll: { timeout: 15_000 } } } });
