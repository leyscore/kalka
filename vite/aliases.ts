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
    { find: '#vue', replacement: resolve(rootDir, 'packages/vue/src') },
    { find: '#core', replacement: resolve(rootDir, 'packages/core/src') },
    { find: '#dom-css', replacement: resolve(rootDir, 'packages/dom-css/src') },
    {
      find: /^@kalka\/dom-css\/browser$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/browser.ts')
    },
    {
      find: /^@kalka\/dom-css\/export$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/export/index.ts')
    },
    {
      find: /^@kalka\/dom-css\/import$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/layers.ts')
    },
    {
      find: /^@kalka\/dom-css\/jsx-runtime$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/jsx/runtime.ts')
    },
    {
      find: /^@kalka\/dom-css\/jsx-dev-runtime$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/import/jsx/dev-runtime.ts')
    },
    {
      find: /^@kalka\/dom-css$/,
      replacement: resolve(rootDir, 'packages/dom-css/src/index.ts')
    },
    {
      find: /^@kalka\/scene-graph$/,
      replacement: resolve(rootDir, 'packages/scene-graph/src/index.ts')
    },
    { find: '@kalka/scene-graph', replacement: resolve(rootDir, 'packages/scene-graph/src') },
    { find: '#engine', replacement: resolve(rootDir, 'packages/engine/src') },
    {
      find: /^@kalka\/engine$/,
      replacement: resolve(rootDir, 'packages/engine/src/index.ts')
    },
    { find: '#emit', replacement: resolve(rootDir, 'packages/emit/src') },
    {
      find: /^@kalka\/emit$/,
      replacement: resolve(rootDir, 'packages/emit/src/index.ts')
    },
    { find: '#design-jsx', replacement: resolve(rootDir, 'packages/design-jsx/src') },
    {
      find: /^@kalka\/design-jsx$/,
      replacement: resolve(rootDir, 'packages/design-jsx/src/index.ts')
    },
    { find: /^@kalka\/pen$/, replacement: resolve(rootDir, 'packages/pen/src/index.ts') },
    { find: '@kalka/pen', replacement: resolve(rootDir, 'packages/pen/src') },
    { find: /^@kalka\/kiwi$/, replacement: resolve(rootDir, 'packages/kiwi/src/index.ts') },
    { find: '@kalka/kiwi', replacement: resolve(rootDir, 'packages/kiwi/src') },
    { find: /^@kalka\/fig$/, replacement: resolve(rootDir, 'packages/fig/src/index.ts') },
    { find: '@kalka/fig', replacement: resolve(rootDir, 'packages/fig/src') },
    {
      find: /^@kalka\/mcp\/discovery$/,
      replacement: resolve(rootDir, 'packages/mcp/src/transport/discovery.ts')
    },
    {
      find: /^@kalka\/mcp\/transport$/,
      replacement: resolve(rootDir, 'packages/mcp/src/transport/paths.ts')
    },
    { find: /^@kalka\/vue$/, replacement: resolve(rootDir, 'packages/vue/src/index.ts') },
    { find: '@kalka/vue', replacement: resolve(rootDir, 'packages/vue/src') },
    { find: /^@kalka\/core$/, replacement: resolve(rootDir, 'packages/core/src/index.ts') },
    { find: '@kalka/core', replacement: resolve(rootDir, 'packages/core/src') },
    {
      find: 'opentype.js',
      replacement: resolve(rootDir, 'node_modules/opentype.js/dist/opentype.mjs')
    }
  ]
}
