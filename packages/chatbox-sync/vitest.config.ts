import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Isolated config so vitest does not walk up to the root vitest.config.ts or
// pick up the project's postcss.config.js (which requires dev deps not
// available in this standalone verification environment).
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  css: {
    postcss: {
      plugins: [],
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globals: false,
  },
})