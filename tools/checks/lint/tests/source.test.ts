import { describeConventions } from './helpers/conventions.ts'

const CORE = 'packages/core/src/vector/union.ts'
const SCENE = 'packages/core/src/canvas/scene.ts'
const SDK_ROOT = 'packages/vue/src/canvas/use.ts'
const APP_ROOT = 'src/app/shell/create.ts'
const APP = 'src/app/shell/menu.ts'
const TEST = 'tests/engine/run.ts'

const lines = (count: number): string => 'run()\n'.repeat(count)

describeConventions({
  'no-structuredclone-scene-arrays': {
    flags: ['structuredClone(layer.fills)', 'structuredClone(a.b.styleRuns)'],
    allows: ['structuredClone(layer.name)', 'structuredClone(fills)', 'copyFills(layer.fills)']
  },
  'no-direct-selection-tool-state-mutation': {
    flags: ['editor.state.selectedIds = ids', "store.editor.state.activeTool = 'PEN'"],
    allows: [
      'editor.state.zoom = 2',
      'selectedIds = ids',
      'draft.selectedIds = ids',
      ['packages/core/src/editor/select.ts', 'editor.state.selectedIds = ids']
    ]
  },
  'no-direct-graph-emitter-subscriptions': {
    flags: ["graph.emitter.on('changed', run)"],
    allows: ["emitter.on('changed', run)", 'graph.onNodeEvents(run)']
  },
  'no-direct-graph-nodes': {
    flags: [
      'graph.nodes.size',
      'sceneGraph.nodes.get(id)',
      'for (const layer of editor.graph.nodes.values()) run(layer)',
      'const layers = this.graph.nodes'
    ],
    allows: [
      'graph.getNode(id)',
      'cluster.nodes.length',
      ['packages/scene-graph/src/walk.ts', 'this.graph.nodes.get(id)']
    ]
  },
  'no-searching-every-node': {
    flags: [
      '[...graph.getAllNodes()].filter((layer) => layer.visible)',
      "for (const layer of graph.getAllNodes()) if (layer.type === 'TEXT') run(layer)",
      "for (const layer of graph.getAllNodes()) { if (layer.type !== 'TEXT' || !on) continue; run(layer) }"
    ],
    allows: [
      "graph.nodesOfType('TEXT').filter((layer) => layer.visible)",
      '[...graph.getAllNodes()].map(write)',
      'for (const layer of graph.getAllNodes()) run(layer)',
      "for (const layer of graph.getAllNodes()) { if (layer.type === 'CANVAS') continue; run(layer) }",
      [TEST, '[...graph.getAllNodes()].filter((layer) => layer.visible)'],
      "for (const layer of layers) if (layer.type === 'TEXT') run(layer)"
    ]
  },
  'no-created-without-loaded': {
    flags: ["editor.onEditorEvent('node:created', run)", "useEditorEvent('node:created', run)"],
    allows: [
      "useEditorEvent('node:created', run); useEditorEvent('nodes:loaded', runAll)",
      "editor.onEditorEvent('node:deleted', run)"
    ]
  },
  'no-zoom-in-scene-drawing': {
    flags: [
      [SCENE, 'pen.setStrokeWidth(2 / view.zoom)'],
      [SCENE, 'effectRasterScale(() => view.zoom)'],
      ['packages/core/src/canvas/text/glyphs.ts', 'const hairline = 1 / view.zoom'],
      ['packages/core/src/canvas/paint/strokes.ts', 'const hairline = 1 / view.zoom'],
      ['packages/core/src/canvas/effects/shadows.ts', 'const hairline = 1 / view.zoom'],
      ['packages/core/src/canvas/shape/index.ts', 'const hairline = 1 / view.zoom'],
      ['packages/core/src/canvas/boolean.ts', 'const hairline = 1 / view.zoom']
    ],
    allows: [
      [SCENE, 'effectRasterScale(view.zoom * view.dpr)'],
      [SCENE, "const saved = preferences['zoom']"],
      ['packages/core/src/canvas/overlays/grid.ts', 'const hairline = 1 / view.zoom']
    ]
  },
  'no-hardcoded-color-constants': {
    flags: ['const ink = { r: 0, g: 0, b: 0, a: 1 }', "const none = { 'a': 0, b: 0, g: 0, r: 0 }"],
    allows: [
      'const ink = { r: 0, g: 0, b: 0.2, a: 1 }',
      'const ink = { r: 0, g: 0, b: 0 }',
      'const ink = { ...base, r: 0, g: 0, b: 0, a: 1 }',
      [TEST, 'const ink = { r: 0, g: 0, b: 0, a: 1 }']
    ]
  },
  'no-hand-rolled-color': {
    flags: ['const css = `rgb(#{r}, #{g}, #{b})`', 'const css = `1px solid rgba(#{rest})`'],
    allows: [
      'const css = colorToCSS(ink)',
      "const css = 'rgb(0, 0, 0)'",
      ['packages/scene-graph/src/color/index.ts', 'const css = `rgb(#{r}, #{g}, #{b})`']
    ]
  },
  'no-math-random': {
    flags: ['const seed = Math.random()'],
    allows: ['const seed = randomInt(10)', 'const seed = Math.round(1.2)', 'dice.random()']
  },
  'no-typeof-window-check': {
    flags: ["if (typeof window === 'undefined') run()", "if ('undefined' !== typeof window) run()"],
    allows: [
      'if (IS_BROWSER) run()',
      "if (typeof frame === 'undefined') run()",
      [
        'packages/core/src/constants/environment.ts',
        "export const IS_BROWSER = typeof window !== 'undefined'"
      ]
    ]
  },
  'no-direct-storage-access': {
    flags: [
      'localStorage.clear()',
      'window.sessionStorage.clear()',
      'const stores = { [localStorage]: 1 }'
    ],
    allows: [
      'const sizes = { localStorage: 12 }',
      ['src/app/cache/index.ts', 'localStorage.clear()']
    ]
  },
  'no-core-browser-globals': {
    flags: [
      [CORE, 'const name = navigator.userAgent'],
      [CORE, 'document.title'],
      [CORE, 'run(window)']
    ],
    allows: [
      [CORE, 'run(graph)'],
      ['packages/core/src/canvas/renderer/encode.ts', 'document.createElement(tag)'],
      ['packages/core/src/text/font/browser-faces.ts', 'document.fonts'],
      ['packages/core/src/text/font/installed.ts', 'run(window)'],
      [APP, 'document.title']
    ]
  },
  'no-reflect-delete-global-this-outside-tests': {
    flags: ["Reflect.deleteProperty(globalThis, 'kalka')"],
    allows: [
      "Reflect.deleteProperty(cache, 'kalka')",
      [TEST, "Reflect.deleteProperty(globalThis, 'kalka')"]
    ]
  },
  'no-bun-globals-in-cli': {
    flags: [['packages/cli/src/run.ts', "Bun.file('a.fig')"]],
    allows: [['packages/cli/tests/run.ts', "Bun.file('a.fig')"]]
  },
  'no-direct-kalka-window-internals': {
    flags: ['window.__KALKA_STORE__', "globalThis['__KALKA_DEV__']"],
    allows: ['window.kalka.getStore()', "const name = '__KALKA_DEV__'"]
  },
  'no-direct-kalka-browser-store': {
    flags: ['window.kalka.store', "globalThis['kalka'].store.select(id)"],
    allows: ['window.kalka.getStore()', 'app.kalka.store']
  },
  'no-silent-catch': {
    flags: ['try { run() } catch {}', 'try { run() } catch (error) { ; }'],
    allows: ['try { run() } catch (error) { console.warn(error) }']
  },
  'no-raw-console-format': {
    flags: [
      'console.log(`#{count} layers`)',
      "console.log('layers: ' + count, 'and more: ' + rest)"
    ],
    allows: ['console.log(bold(name))', 'console.log(`done`)', 'console.warn(`#{count} layers`)']
  },
  'no-on-unmounted-in-composition-roots': {
    flags: [
      [SDK_ROOT, 'onUnmounted(stop)'],
      [APP_ROOT, 'onUnmounted(stop)']
    ],
    allows: [
      [SDK_ROOT, 'tryOnScopeDispose(stop)'],
      [APP, 'onUnmounted(stop)']
    ]
  },
  'no-composable-state-wrappers': {
    flags: [[APP, 'function createMenuComposableState() {}']],
    allows: [
      [APP, 'function createMenuState() {}'],
      [CORE, 'function createMenuComposableState() {}']
    ]
  },
  'prefer-vueuse-intervals': {
    flags: [
      [APP, 'const timer = setInterval(run, 10)'],
      [APP, 'window.clearInterval(timer)']
    ],
    allows: [
      [APP, 'useIntervalFn(run, 10)'],
      [CORE, 'const timer = setInterval(run, 10)']
    ]
  },
  'prefer-vueuse-timeouts': {
    flags: [
      [APP_ROOT, 'clearTimeout(timer)'],
      ['src/app/shell/toast/action.ts', 'clearTimeout(timer)']
    ],
    allows: [
      [APP_ROOT, 'const timer = setTimeout(run, 10)'],
      [APP, 'clearTimeout(timer)']
    ]
  },
  'max-composition-root-lines': {
    flags: [[APP_ROOT, lines(261)]],
    allows: [
      [APP_ROOT, lines(260)],
      [APP, lines(261)]
    ]
  },
  'no-broad-double-cast': {
    flags: ['run(layer as unknown as Frame)'],
    allows: [
      'run(layer as Frame)',
      'run(layer as unknown)',
      ['packages/core/src/kiwi/kiwi-schema/read.ts', 'run(layer as unknown as Frame)']
    ]
  },
  'no-unknown-record-double-cast': {
    flags: ['run(layer as unknown as Record< string, unknown >)'],
    allows: [
      'run(layer as unknown as Record<string, string>)',
      'run(layer as Record<string, unknown>)'
    ]
  },
  'no-broad-unknown-type-assertions': {
    flags: [
      'run(input as Record<string, unknown>)',
      'run(<Record<string, unknown>[]>input)',
      'run(input as null | Record<string, unknown>[])',
      'run(input as { ids: unknown[] })',
      'run(input as Map<string, { ids: unknown[] }>)'
    ],
    allows: ['run(input as Frame)', 'run(input as { ids: string[] })', 'run(input as unknown[])']
  },
  'no-local-json-object-aliases': {
    flags: ['type JsonObject = Record<string, unknown>'],
    allows: ['type JsonObject = Record<string, string>', 'type Fields = Record<string, unknown>']
  },
  'no-import-type-annotations': {
    flags: ["let layer: import('./layer').Layer"],
    allows: ["import type { Layer } from './layer'", "const loaded = import('./layer')"]
  },
  'no-ts-suppression-comments': {
    // Assembled so that this file has no such comment itself.
    flags: ['ignore', 'expect-error', 'nocheck', 'check'].map((name) => `// @ts-${name}\nrun()`),
    allows: ['// Checked by tsgo\nrun()']
  },
  'no-inline-named-types': {
    flags: [
      'let origin: { y: number; x: number }',
      'let row: { value: Fill[]; label: string }',
      'let origin: { x: number; y: number; move(): void }'
    ],
    allows: [
      'let origin: Vector',
      'let origin: { x: number }',
      'let origin: { x: string; y: number }'
    ]
  },
  'no-duplicate-type-shapes': {
    flags: [
      'interface A { id: string; size: number }\ninterface B { size: number; id: string }',
      'type A = { id: string; size: 1 | 2 }\ninterface B { id: string; size: 2 | 1 }',
      "interface A { 'id'?: string; run: (a: number) => void }\ntype B = { id?: string; run: (b: number) => void }",
      'type A = { [id: string]: X; list: Array<Y> }\ntype B = { [name: string]: X; list: Array< Y > }'
    ],
    allows: [
      'interface A { id: string; size: number }\ninterface B { id: string; size?: number }',
      'interface A { id: string }\ninterface B { id: string }',
      'interface A { on: boolean; run: (a: string) => void }\ninterface B { on: boolean; run: (a: number) => void }',
      'interface A { on: boolean; pair: [string] }\ninterface B { on: boolean; pair: [number] }'
    ]
  },
  'no-mixed-case-acronym-identifiers': {
    flags: [
      'let pageUrl = 1',
      'function toSvg() {}',
      'let JsonValue2 = 1',
      'this.svgUi = 1',
      "import { parseHtml as parse } from './parse'",
      'const { rowId, htmlApi } = row'
    ],
    allows: [
      'let pageURL = 1',
      'let url = 1',
      'let Uint8 = 1',
      'let clipping = 1',
      'row.pageUrl',
      'run({ pageUrl: 1 })',
      'interface Row { pageUrl: string }',
      "import { toSvg as toSVG } from 'culori'",
      "import SvgIcon from 'icons'",
      'openUrl(link)'
    ]
  },
  'no-conditional-object-spreads': {
    flags: ['run({ ...(on ? { a: 1, b: 2 } : {}) })', 'run({ ...(on ? {} : { a: 1, b: 2 }) })'],
    allows: [
      'run({ ...(on ? { a: 1 } : {}) })',
      'run({ ...(on ? base : {}), ...rest })',
      'run([...(on ? [1, 2] : [])])'
    ]
  },
  'no-useless-pass-through-wrappers': {
    flags: [
      'function open(id, mode) { return show(id, mode) }',
      'const open = (id) => show(id)',
      'const open = function () { return show() }'
    ],
    allows: [
      'const open = (id) => show(id, true)',
      'const open = (id, mode) => show(mode, id)',
      'const open = (id = 1) => show(id)',
      'const open = (id) => panel.show(id)',
      'const open = (id) => { log(id); return show(id) }',
      'function open(id) { return open(id) }'
    ]
  },
  'no-function-alias-imports': {
    flags: ["import { show as showFn } from './panel'"],
    allows: ["import { showFn } from './panel'", "import { show as open } from './panel'"]
  },
  'no-inline-prompt-constants': {
    flags: ['const SYSTEM_PROMPT = `Design`', 'const CONTEXT = `Page #{name}`'],
    allows: ["const PROMPT_FILE = 'system.md'", 'const prompt = `Design`']
  }
})
