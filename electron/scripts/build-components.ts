/**
 * Bundles what runs a project's own components (`src/app-components/host.ts`) into
 * `dist/components`. It runs in a process of its own, with the person's Node or Electron as Node.
 */
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const electron = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(electron, 'src/app-components')
const outdir = join(electron, 'dist/components')

const vueCompilerDist: Bun.BunPlugin = {
  // The build for Node asks for every template language by `require`; this one has it all inside.
  name: 'vue-compiler-dist',
  setup(build) {
    build.onResolve({ filter: /^vue\/compiler-sfc$/ }, () => {
      const vue = Bun.resolveSync('vue/package.json', electron)
      return {
        path: Bun.resolveSync('@vue/compiler-sfc/dist/compiler-sfc.esm-browser.js', dirname(vue))
      }
    })
  }
}

await rm(outdir, { recursive: true, force: true })
const built = await Bun.build({
  entrypoints: [join(source, 'host.ts')],
  outdir,
  target: 'node',
  format: 'esm',
  minify: true,
  plugins: [vueCompilerDist]
})
if (!built.success) {
  for (const log of built.logs) console.error(log)
  process.exit(1)
}
await mkdir(outdir, { recursive: true })
await copyFile(join(source, 'serve/reader.js'), join(outdir, 'reader.js'))
