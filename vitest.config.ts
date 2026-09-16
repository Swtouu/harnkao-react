import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // jsdom's Blob/FormData/Request don't interop with real Fetch API bodies — opt a
    // file into it with `// @vitest-environment jsdom` only when it needs window/localStorage.
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'api/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.{ts,tsx}', 'api/**/*.ts'],
      exclude: ['src/**/*.test.{ts,tsx}', 'api/**/*.test.ts', 'src/test/**', 'api/_lib/fakeSupabase.ts', 'src/main.tsx', 'src/vite-env.d.ts']
    }
  }
})
