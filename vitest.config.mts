import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/m2.*.test.ts',
      'tests/m3.*.test.ts',
      'tests/m4.*.test.ts',
      'tests/m5.*.test.ts',
      'tests/m6.*.test.ts',
      'tests/m7.*.test.ts',
      'tests/m8.*.test.ts',
      'tests/m9.*.test.ts',
      'tests/m11.*.test.ts'
    ],
    environment: 'node'
  }
});
