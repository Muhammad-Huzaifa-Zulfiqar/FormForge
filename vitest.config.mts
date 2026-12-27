import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // The logic: libraries, API routes and server actions. Pages are checked in the browser.
    coverage: {
      include: ['src/lib/**/*.ts', 'src/app/**/route.ts', 'src/app/**/actions.ts'],
      exclude: ['src/**/*.test.ts', 'src/lib/supabase/**'],
      reporter: ['text'],
      thresholds: { lines: 85, statements: 85, functions: 85, branches: 80 },
    },
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
