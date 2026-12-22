import { defineConfig } from 'tsdown'
import raw from 'unplugin-raw/rolldown'

// Each module is a file of its own, so that an app loads only what it uses. What the manifest
// lists as a dependency stays an import.
export default defineConfig({
  entry: ['src/**/*.ts', '!src/**/*.d.ts'],
  unbundle: true,
  // Prompts and the authoring reference import Markdown as text.
  plugins: [raw()],
  deps: { onlyBundle: false },
  platform: 'neutral',
  dts: true,
  sourcemap: true
})
