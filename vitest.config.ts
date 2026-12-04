import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Same `~/` alias the app uses (see tsconfig.json), so client modules can be tested.
  resolve: { alias: { '~': path.resolve(__dirname, 'src') } },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node'
  }
});
