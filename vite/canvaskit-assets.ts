import { createReadStream, existsSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Plugin, PreviewServer, ViteDevServer } from 'vite'

const FILE = 'canvaskit.wasm'

/** Answers for the file with the package's own, as built pages have it at their root. */
function serveFromPackage(server: ViteDevServer | PreviewServer, file: string): void {
  server.middlewares.use(`/${FILE}`, (_request, response, next) => {
    if (!existsSync(file)) {
      next()
      return
    }
    response.setHeader('Content-Type', 'application/wasm')
    // The file changes with the package's version, and its address does not.
    response.setHeader('Cache-Control', 'no-cache')
    createReadStream(file).on('error', next).pipe(response)
  })
}

/** Puts CanvasKit's WebAssembly beside the page, where `getCanvasKit` looks for it. */
export function copyCanvasKitAssetsPlugin(): Plugin {
  let root = process.cwd()
  const packaged = () => join(root, 'node_modules/canvaskit-wasm/bin', FILE)
  const serve = (server: ViteDevServer | PreviewServer) => {
    serveFromPackage(server, packaged())
  }
  return {
    name: 'copy-canvaskit-wasm',
    enforce: 'pre',
    configResolved(config) {
      root = config.root
    },
    // Into `public`, before Vite copies that folder to the build.
    async buildStart() {
      if (existsSync(packaged())) await copyFile(packaged(), join(root, 'public', FILE))
      else this.warn(`${packaged()} is missing; run \`bun install\``)
    },
    configureServer: serve,
    configurePreviewServer: serve
  }
}
