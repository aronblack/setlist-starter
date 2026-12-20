import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores(['.next/**', 'out/**', 'build/**', 'coverage/**', 'next-env.d.ts']),
  // Phase 0 baseline: retain visibility of inherited debt without blocking stabilization.
  // Delete these specific exceptions as Phases 1, 2 and 4 replace the legacy implementations.
  {
    files: [
      'app/api/item/route.ts',
      'app/api/search/route.ts',
      'app/builder/\\[id\\]/page.tsx',
      'app/builder/studio/page.tsx',
      'app/explore/page.tsx',
      'app/shows/\\[year\\]/\\[date\\]/\\[identifier\\]/page.tsx',
    ],
    rules: { '@typescript-eslint/no-explicit-any': 'warn' },
  },
  {
    files: ['app/api/search/route.ts'],
    rules: { 'prefer-const': 'warn' },
  },
  {
    files: [
      'app/builder/studio/page.tsx',
      'app/components/BuilderQueue.tsx',
      'app/components/PlayerProvider.tsx',
    ],
    rules: { 'react-hooks/set-state-in-effect': 'warn' },
  },
])
