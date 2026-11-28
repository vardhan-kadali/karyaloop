import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/m2.*.test.ts', 'tests/m3.*.test.ts'],
    environment: 'node'
  }
});
