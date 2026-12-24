import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The ONNX runtime's WebAssembly files, served by the app itself: Transformers.js would otherwise
 * fetch them from a CDN, which the desktop app's content policy refuses and offline cannot reach.
 */
function onnxRuntimeDist(rootDir: string): string {
  // Next to Transformers.js, whether the install hoists packages or keeps each one's own.
  const transformers = realpathSync(resolve(rootDir, 'node_modules/@huggingface/transformers'))
  return resolve(transformers, '../../onnxruntime-web/dist')
}

/** Packages whose own files import one another as `#name/…`. */
const OWN_IMPORTS = ['vue', 'core', 'dom-css', 'engine', 'emit', 'design-jsx']
/** Packages that any file of may be imported, as `@kalka/name/path`. */
const OPEN_PACKAGES = ['scene-graph', 'pen', 'kiwi', 'fig', 'vue', 'core']
/** What each import of a package without the rest open stands for, in its `src`. */
const ENTRIES: Record<string, string> = {
  'dom-css': 'index.ts',
  'dom-css/browser': 'browser.ts',
  'dom-css/export': 'export/index.ts',
  'dom-css/import': 'import/layers.ts',
  'dom-css/jsx-runtime': 'import/jsx/runtime.ts',
  'dom-css/jsx-dev-runtime': 'import/jsx/dev-runtime.ts',
  engine: 'index.ts',
  emit: 'index.ts',
  'design-jsx': 'index.ts',
  'mcp/discovery': 'transport/discovery.ts',
  'mcp/transport': 'transport/paths.ts'
}

/** Kalka's packages from their sources, so that a change shows without building them. */
function packageAliases(rootDir: string) {
  const sources = (name: string) => resolve(rootDir, 'packages', name, 'src')
  const exactly = (specifier: string) => new RegExp(`^@kalka/${specifier}$`)
  return [
    ...OWN_IMPORTS.map((name) => ({ find: `#${name}`, replacement: sources(name) })),
    ...Object.entries(ENTRIES).map(([specifier, file]) => ({
      find: exactly(specifier),
      replacement: resolve(sources(specifier.split('/')[0]), file)
    })),
    ...OPEN_PACKAGES.flatMap((name) => [
      { find: exactly(name), replacement: resolve(sources(name), 'index.ts') },
      { find: `@kalka/${name}`, replacement: sources(name) }
    ])
  ]
}

export function createKalkaAliases(rootDir: string) {
  const emptyNodeModule = resolve(rootDir, 'vite/empty-node-module.ts')

  return [
    // The desktop app runs on Electron: Tauri's modules are stand-ins over its IPC bridge.
    {
      find: /^@tauri-apps\/(api\/(?:core|event|path|window|webviewWindow))$/,
      replacement: `${resolve(rootDir, 'src/app/platform/tauri')}/$1`
    },
    {
      find: /^@tauri-apps\/plugin-(fs|dialog|shell|clipboard-manager|opener|os|process|updater)$/,
      replacement: `${resolve(rootDir, 'src/app/platform/tauri/plugin')}/$1`
    },
    // cssom's `browser` build is a script global with no named exports; its CommonJS entry is plain JS.
    {
      find: /^@acemir\/cssom$/,
      replacement: resolve(rootDir, 'packages/dom-css/node_modules/@acemir/cssom/lib/index.js')
    },
    // Only the grammars the chat highlights, not the ~250 the full `shiki` entry ships.
    { find: /^shiki$/, replacement: resolve(rootDir, 'src/app/shell/markdown/shiki.ts') },
    { find: /^fs$/, replacement: emptyNodeModule },
    { find: /^path$/, replacement: emptyNodeModule },
    { find: '#onnx-wasm', replacement: onnxRuntimeDist(rootDir) },
    // Learn the basics, the demo document, which the welcome draws on its canvas.
    { find: '#demo-document', replacement: resolve(rootDir, 'assets/demo/learn-the-basics') },
    { find: '@', replacement: resolve(rootDir, 'src') },
    ...packageAliases(rootDir),
    {
      find: 'opentype.js',
      replacement: resolve(rootDir, 'node_modules/opentype.js/dist/opentype.mjs')
    }
  ]
}
