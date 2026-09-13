import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Validates the host-side wiring without a full pnpm install. Aliases point
// at the actual TS source so the bridge tests exercise the real code paths;
// `electron`, `electron-log/main` are stubbed inside the test files via
// vi.mock. This config is for local verification only.
export default defineConfig({
  css: { postcss: { plugins: [] } },
  resolve: {
    alias: [
      // Longer prefixes must precede shorter ones; vite matches in order.
      { find: /^@chatbox\/sync\/ports\/clock/, replacement: path.resolve(__dirname, 'src/ports/clock.ts') },
      { find: /^@chatbox\/sync\/ports\/logger/, replacement: path.resolve(__dirname, 'src/ports/logger.ts') },
      { find: /^@chatbox\/sync\/ports\/storage/, replacement: path.resolve(__dirname, 'src/ports/storage.ts') },
      { find: /^@chatbox\/sync\/ports\/remote-store/, replacement: path.resolve(__dirname, 'src/ports/remote-store.ts') },
      { find: /^@chatbox\/sync\/ports$/, replacement: path.resolve(__dirname, 'src/ports/index.ts') },
      { find: /^@chatbox\/sync\/domain\/types/, replacement: path.resolve(__dirname, 'src/domain/types.ts') },
      { find: /^@chatbox\/sync\/domain\/codec/, replacement: path.resolve(__dirname, 'src/domain/codec.ts') },
      { find: /^@chatbox\/sync\/domain\/policy/, replacement: path.resolve(__dirname, 'src/domain/policy.ts') },
      { find: /^@chatbox\/sync\/domain\/merge/, replacement: path.resolve(__dirname, 'src/domain/merge.ts') },
      { find: /^@chatbox\/sync\/domain\/diff/, replacement: path.resolve(__dirname, 'src/domain/diff.ts') },
      { find: /^@chatbox\/sync$/, replacement: path.resolve(__dirname, 'src/index.ts') },
      { find: /^@shared\/sync$/, replacement: path.resolve(__dirname, '../../src/shared/sync/index.ts') },
      { find: /^@shared\/oauth$/, replacement: path.resolve(__dirname, '../../src/shared/oauth/index.ts') },
      { find: /^@chatbox\/sync/, replacement: path.resolve(__dirname, 'src/index.ts') },
      { find: /^@\/storage\/(.*)$/, replacement: path.resolve(__dirname, '../../src/renderer/storage/$1') },
      { find: /^@\/platform$/, replacement: path.resolve(__dirname, '../../src/renderer/platform/index.ts') },
      { find: /^@\/variables$/, replacement: path.resolve(__dirname, '../../src/renderer/variables.ts') },
      { find: /^@\/lib\/(.*)$/, replacement: path.resolve(__dirname, '../../src/renderer/lib/$1') },
      { find: /^@\/hooks\/(.*)$/, replacement: path.resolve(__dirname, '../../src/renderer/hooks/$1') },
      { find: /^@\/components\/(.*)$/, replacement: path.resolve(__dirname, '../../src/renderer/components/$1') },
      { find: /^@shared\/(.*)$/, replacement: path.resolve(__dirname, '../../src/shared/$1.ts') },
    ],
  },
  test: {
    environment: 'node',
    include: [
      '../../src/main/sync/**/*.test.ts',
      '../../src/renderer/platform/sync-adapters.test.ts',
      '../../src/renderer/platform/cloud-sync-controller.test.ts',
      '../../src/renderer/storage/CloudSyncSettingsStorage.test.ts',
    ],
    globals: false,
  },
})