import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: 'src/index.ts',
  outDir: 'dist',
  platform: 'neutral',
  hash: false,
  dts: true,
  sourcemap: true,
  // The scene graph is a peer: a copy of its own would make graphs of another class.
  deps: { neverBundle: [/^@kalka\/scene-graph(\/|$)/], onlyBundle: false }
})
