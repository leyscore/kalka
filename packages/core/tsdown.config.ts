import { defineConfig } from 'tsdown'
import raw from 'unplugin-raw/rolldown'

// Each module is a file of its own, so that an app loads only what it uses. What the manifest
// lists as a dependency stays an import.
export default defineConfig({
  entry: ['src/**/*.ts', '!src/**/*.d.ts'],
  unbundle: true,
  // Some modules import a .md file for its text, such as a prompt or the guide to design JSX.
  plugins: [raw()],
  deps: { onlyBundle: false },
  platform: 'neutral',
  dts: true,
  sourcemap: true
})
