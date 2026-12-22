import { defineConfig } from 'tsdown'

// The programs, then what the desktop app and the CLI import from them.
const PROGRAMS = ['index', 'server', 'stdio'].map((name) => `src/${name}.ts`)

export default defineConfig({
  entry: [
    ...PROGRAMS,
    {
      transport: 'src/transport/paths.ts',
      discovery: 'src/transport/discovery.ts',
      tools: 'src/tool/index.ts'
    }
  ],
  platform: 'node',
  dts: true,
  sourcemap: true,
  treeshake: false,
  deps: { onlyBundle: false }
})
