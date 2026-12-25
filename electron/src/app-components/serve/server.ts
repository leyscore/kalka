import { readFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { InlineConfig, Plugin, ViteDevServer } from 'vite'

import { readCatalog } from '../catalog'
import type { AppComponent } from '../protocol'
import { Marks } from './marks'
import { PREVIEW_MODULE, PREVIEW_PATH, previewModule, previewPage } from './preview'
import { globalStyles, type Project } from './project'

type Vite = { createServer: (config: InlineConfig) => Promise<ViteDevServer> }

const isVite = (value: unknown): value is Vite =>
  typeof value === 'object' &&
  value !== null &&
  'createServer' in value &&
  typeof value.createServer === 'function'

const READER = `\0${PREVIEW_MODULE}reader`
/** Changes that come together, as when a branch is switched, are told once. */
const SETTLE_MS = 120

export interface ProjectServer {
  address: string
  marks: Marks
  /** The project's components, read again from its files. */
  components: () => Promise<AppComponent[]>
  /** The file an import names, from the root of the project; null outside of it. */
  resolve: (from: string, importer: string) => Promise<string | null>
  /** Makes the next page draw files as they are now. */
  refresh: () => void
}

/**
 * Starts the project's own Vite, with its own settings and plugins, so that a component looks as it
 * does in the app. Nothing of the project is written: what Vite keeps goes to a folder of its own
 * beside its usual one.
 */
export async function serveProject(
  project: Project,
  onChange: (files: string[]) => void
): Promise<ProjectServer> {
  const { root } = project
  const marks = new Marks()
  let components: AppComponent[] = []
  const vite: unknown = await import(pathToFileURL(project.vite).href)
  if (!isVite(vite)) throw new Error('The project’s Vite could not be started.')
  const files = { react: 'src/**/*.{jsx,tsx}', vue: 'src/**/*.vue' }[project.framework]
  const server = await vite.createServer({
    root,
    appType: 'custom',
    cacheDir: join(root, 'node_modules/.vite-kalka'),
    clearScreen: false,
    logLevel: 'warn',
    plugins: [
      markPlugin(root, marks),
      previewPlugin(project, (id) => components.find((component) => component.id === id))
    ],
    // Found at the start, so that no page has to load twice.
    optimizeDeps: {
      entries: ['index.html', files, '!**/*.{test,spec,stories}.*'],
      include:
        project.framework === 'react'
          ? ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime']
          : ['vue']
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      open: false,
      hmr: false,
      https: undefined
    }
  })
  await server.listen()
  const address = server.resolvedUrls?.local[0]
  if (!address) throw new Error('The project’s server has no address.')

  const local = (file: string) => {
    const path = relative(root, file)
    return path.startsWith('..') || path.includes('node_modules') ? null : path.split(sep).join('/')
  }
  const resolve = async (from: string, importer: string) => {
    const found = await server.pluginContainer.resolveId(from, join(root, importer))
    return found ? local(found.id.replace(/\?.*$/, '')) : null
  }

  let changed = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  server.watcher.on('all', (_event, path) => {
    const file = local(path)
    if (
      !file ||
      !/\.(?:[cm]?[jt]sx?|vue|css|s[ac]ss|less|styl|json|svg|png|jpe?g|webp)$/.test(file)
    )
      return
    changed.add(file)
    clearTimeout(timer)
    timer = setTimeout(() => {
      server.moduleGraph.invalidateAll()
      onChange([...changed])
      changed = new Set()
    }, SETTLE_MS)
  })
  return {
    address: new URL(PREVIEW_PATH, address).href,
    marks,
    resolve,
    refresh: () => server.moduleGraph.invalidateAll(),
    components: async () => (components = await readCatalog(root, project.framework, resolve))
  }
}

/** Marks the elements of the project's own files, before anything else reads them. */
function markPlugin(root: string, marks: Marks): Plugin {
  return {
    name: 'kalka:marks',
    enforce: 'pre',
    transform(code, id) {
      const [path, query] = id.split('?')
      if (query || !/\.(?:jsx|tsx|vue)$/.test(path) || path.includes('/node_modules/')) return null
      const file = relative(root, path).split(sep).join('/')
      if (file.startsWith('..')) return null
      try {
        return marks.mark(file, code) as { code: string; map: null } | null
      } catch {
        // Code with an error is told by the tool that builds it, with its place.
        return null
      }
    }
  }
}

function previewPlugin(
  project: Project,
  componentOf: (id: string) => AppComponent | undefined
): Plugin {
  return {
    name: 'kalka:preview',
    enforce: 'pre',
    resolveId: (id) => {
      const plain = id.startsWith('\0') ? id.slice(1) : id
      return plain.startsWith(PREVIEW_MODULE) ? `\0${plain}` : null
    },
    async load(id) {
      if (id === READER)
        return readFile(join(dirname(fileURLToPath(import.meta.url)), 'reader.js'), 'utf8')
      if (!id.startsWith(`\0${PREVIEW_MODULE}`)) return null
      const component = componentOf(decodeURIComponent(id.slice(PREVIEW_MODULE.length + 1)))
      if (!component) throw new Error('This component is no longer in the project.')
      return previewModule(project, component, await globalStyles(project.root))
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://localhost')
        if (!url.pathname.endsWith(PREVIEW_PATH)) return next()
        response.setHeader('content-type', 'text/html')
        response.end(previewPage(url.searchParams.get('component') ?? ''))
      })
    }
  }
}
