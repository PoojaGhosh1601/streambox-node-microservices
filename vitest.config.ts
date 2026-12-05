import { readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Tests import the shared packages straight from their TypeScript sources,
// so `npm test` works without building first.
const packagesDir = path.resolve(__dirname, 'packages');
const alias = Object.fromEntries(
  readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => [`@streambox/${entry.name}`, path.join(packagesDir, entry.name, 'src/index.ts')]),
);

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'services/*/test/**/*.test.ts'],
    env: { LOG_LEVEL: 'silent', NODE_ENV: 'test' },
  },
});
