import { defineConfig } from 'tsdown'
import raw from 'unplugin-raw/rolldown'

import { sharedModules } from '../../tools/release/package-artifacts/src/bundle.ts'

// The authoring guide is a Markdown file, which `raw` turns into a string.
export default defineConfig({ ...sharedModules(import.meta.dirname), plugins: [raw()] })
