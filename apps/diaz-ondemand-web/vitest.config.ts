import path from 'node:path';
import { defineConfig } from 'vitest/config';

// The page tests need what Next supplies at build time: the `@/` alias and the
// automatic JSX runtime, since tsconfig.json leaves JSX for Next to compile.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve(__dirname) } },
});
