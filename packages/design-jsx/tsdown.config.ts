import { defineConfig } from 'tsdown'
import raw from 'unplugin-raw/rolldown'

import { sharedModules } from '../../tools/release/package-artifacts/src/bundle.ts'

// `reference.ts` imports the authoring guide as text.
export default defineConfig({ ...sharedModules(import.meta.dirname), plugins: [raw()] })
