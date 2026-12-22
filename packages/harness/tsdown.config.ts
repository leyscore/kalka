import { defineConfig } from 'tsdown'

export default defineConfig({
  // `stdio` is the `kalka-harness` command, `index` what a host imports.
  entry: ['src/index.ts', 'src/stdio.ts'],
  outDir: 'dist',
  clean: true,
  format: 'esm',
  platform: 'node',
  dts: true,
  sourcemap: true,
  treeshake: false,
  deps: { neverBundle: [/^@ai-sdk\//, /^node:/], onlyBundle: false }
})
