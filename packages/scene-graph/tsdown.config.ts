import { defineConfig } from 'tsdown'

import { sharedModules } from '../../tools/release/package-artifacts/src/bundle.ts'

export default defineConfig(sharedModules(import.meta.dirname))
