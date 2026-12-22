import { describeConventions } from './helpers/conventions.ts'

const parsed = (source: string): string =>
  `declare const text: string; declare const reply: Response; ${source}`

describeConventions({
  'no-hand-rolled-base64': {
    flags: [
      "atob('S2Fsa2E=')",
      'btoa(name)',
      "self.atob('S2Fsa2E=')",
      "window['btoa'](name)",
      "Buffer.from(image, 'base64')",
      "Buffer.from(token, 'base64url')",
      "digest.toString('base64')"
    ],
    allows: [
      "import { decode } from 'js-base64'; decode('S2Fsa2E=')",
      'const read = (atob: (text: string) => string) => atob(name)',
      "Buffer.from(name, 'utf8')",
      "digest.toString('hex')",
      'count.toString()'
    ]
  },
  'no-unvalidated-json-parse': {
    flags: [
      'JSON.parse(text) as Settings',
      '<Settings>JSON.parse(text)',
      '(JSON.parse(text)) as { theme: string }',
      'JSON.parse(text) as unknown as string[]',
      "JSON['parse'](text) as Settings",
      'window.JSON.parse(text) as Settings',
      '(await reply.json()) as Settings',
      '(await reply?.json()) as Settings',
      'reply.json() as Promise<Settings>',
      "(await Bun.file('settings.json').json()) as Settings"
    ].map(parsed),
    allows: [
      'JSON.parse(text) as unknown',
      'const settings: unknown = JSON.parse(text)',
      'JSON.stringify(reply) as Serialized',
      '(await reply.json()) as unknown',
      'reply.json() as Promise<(unknown)>',
      "form.json('settings') as Settings",
      'const JSON = { parse: Number }; JSON.parse(text) as Count'
    ].map(parsed)
  },
  'prefer-es-toolkit': {
    flags: [
      '[...new Set(layers.map((layer) => layer.name))]',
      '[...new Set([...first, ...second])]',
      "Array.from(new Set(line.split(' ')))",
      'names.filter(Boolean)'
    ],
    allows: [
      // Without types, `names` may be a string or an iterator, which uniq does not take.
      '[...new Set(names)]',
      'Array.from(new Set([1, 2]), (value) => value * 2)',
      'sizes.filter((size) => size > 4)',
      'layersByID.values().filter(Boolean)',
      // The page that runs these callbacks has no imports.
      'page.evaluate(() => names.filter(Boolean))',
      "page.$$eval('li', () => [...new Set([1, 2])])",
      'const Boolean = isVisible; layers.filter(Boolean)',
      'const unique = (Set) => [...new Set([1, 2])]'
    ]
  },
  'no-module-mocking': {
    flags: [
      "vi.mock('./fonts')",
      "jest['doMock']('./fonts')",
      "jest.unstable_mockModule('./fonts')",
      "import { mock } from 'bun:test'; mock.module('./fonts', () => ({}))",
      "import { mock as replace } from 'bun:test'; replace['module']('./fonts', () => ({}))",
      "import { jest } from 'bun:test'; jest.mock('./fonts')",
      "import { jest as framework } from '@jest/globals'; framework.mock('./fonts')",
      "import { vi as framework } from 'vitest'; framework.mock('./fonts')",
      "import { vitest } from 'vitest'; vitest.mock('./fonts')"
    ],
    allows: [
      "vi.spyOn(fonts, 'load')",
      "import { mock } from 'bun:test'; mock(() => 1)",
      "import { vi } from './testing'; vi.mock('./fonts')",
      'const mock = { module() {} }; mock.module()',
      'const run = (jest: Runner) => jest.mock()'
    ]
  },
  'no-reduce-accumulator-copy': {
    flags: [
      'rows.reduce((all, row) => all.concat(row.cells), [])',
      'rows.reduceRight((all, row) => all.toSpliced(0, 0, row), [])',
      'const none: Row[] = []; rows.reduce((all, row) => all.with(0, row), none)',
      'rows.reduce((all, row) => { const next = all.slice(); next.push(row); return next }, [])',
      'rows.reduce((all, row) => Object.assign({}, all, { [row.id]: row }), {})',
      'rows.reduce((all, row) => Array.from(all), [])',
      // These bounds still keep everything, or all but a fixed number of items.
      'rows.reduce((all, row) => all.slice(1), [])',
      'rows.reduce((all, row) => all.slice(0, -1), [])',
      'rows.reduce((all, row) => all.slice(-0), [])',
      'rows.reduce((all, row) => all.slice(-0.5), [])'
    ],
    allows: [
      'rows.reduce((all, row) => { all.push(row); return all }, [])',
      'rows.reduce((all, row) => Object.assign(all, { [row.id]: row }), {})',
      'rows.reduce((all, row) => row.cells.concat(1), [])',
      'rows.reduce(collect, [])',
      // Text is not copied by reference, and nothing says that `start` is an array.
      'rows.reduce((all, row) => all.concat(row), start)',
      'rows.map((row) => row.slice())',
      'const loop = loop.map(Number); rows.reduce((all, row) => all.slice(), loop)',
      // At most a fixed number of items.
      'rows.reduce((all, row) => all.slice(0, 3), [])',
      'rows.reduce((all, row) => all.slice(0, 0), [])',
      'rows.reduce((all, row) => all.slice(0, -0.5), [])',
      'rows.reduce((all, row) => all.slice(-3), [])',
      'rows.reduce((all, row) => all.slice(-1.5), [])'
    ]
  },
  'no-widen-then-assert': {
    flags: [
      'const layer: Layer = find(); const any: unknown = layer; use(any as Layer)',
      'const layer = { id: 1 }; const any: any = (layer); use(<Layer>any)',
      'const layer = { id: 1 }; const any = layer as object; use(any as { id: number })',
      'const layer: Layer = find(); const any: object = layer; use(any as Layer)',
      'const ids = { a: 1 }; const any: Record<string, unknown> = ids; use(any as Record<string, number>)',
      'const ids = { a: 1 }; const any: Readonly<{ [id: string]: unknown }> = ids; use(any as { a: number })',
      '/* 图层 🎨 */ const layer: Layer = find(); const any: object = layer; use(any as Layer)'
    ],
    allows: [
      'declare const input: unknown; use(input as Layer)',
      'const read = (input: unknown) => input as Layer',
      'const any: unknown = find(); use(any as Layer)',
      'const layer: Layer = find(); use(layer as Named)',
      'const layer: Layer = find(); const any: unknown = layer; use(any as object)',
      'const layer: Layer = find(); const any: unknown = layer; const later = () => any as Layer',
      'const layer: Layer = find(); const any: object = layer; use(any as Named)',
      'const none: Record<string, unknown> = {}; use(none as Record<string, number>)',
      'let any: unknown = 1; any = find(); use(any as Layer)'
    ]
  }
})
