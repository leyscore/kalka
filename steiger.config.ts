import { defineConfig } from 'steiger'

import { architecture } from './tools/checks/architecture/src/plugin.ts'

// Kalka is not laid out in Feature-Sliced Design layers, so Steiger's own preset does not apply:
// it would take src/ and packages/ for misspelled layers. Every rule of ours is an error.
export default defineConfig([
  architecture,
  {
    ignores: ['.claude', 'demo-recordings', 'dist', 'node_modules', 'public', 'scratch'].map(
      (folder) => `${folder}/**`
    )
  },
  {
    rules: Object.fromEntries(
      architecture.ruleDefinitions.map(({ name }) => [name, 'error' as const])
    )
  }
])
