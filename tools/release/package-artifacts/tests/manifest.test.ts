import { describe, expect, test } from 'bun:test'

import {
  entrypointsOf,
  importSpecifiers,
  manifestProblems
} from '#package-artifacts/manifest/entrypoints'
import { parseManifest, type PackageManifest } from '#package-artifacts/manifest/schema'

const library: PackageManifest = {
  name: '@kalka/library',
  version: '1.0.0',
  files: ['dist'],
  exports: {
    '.': { types: './dist/index.d.ts', bun: './dist/index.js', import: './dist/index.js' },
    './tools': { import: './dist/tools.js' },
    './icons/*': { import: './dist/*.js' },
    './package.json': './package.json'
  }
}

function messages(changes: Partial<PackageManifest>): string[] {
  return manifestProblems({ ...library, ...changes }).map((it) => `${it.field}: ${it.message}`)
}

describe('reading a manifest', () => {
  test.each([
    ['exports that are a number', { exports: 42 }],
    ['a condition that is not a file', { exports: { '.': { bun: true } } }],
    ['a list of dependencies', { dependencies: [] }],
    ['a dependency without a range', { dependencies: { other: 1 } }],
    ['files that are not a list', { files: 'dist' }],
    ['a command that is not a file', { bin: { cli: false } }],
    ['a script that is not a command', { scripts: { build: 1 } }],
    ['a list of imports', { imports: [] }],
    ['a wrong publish setting', { publishConfig: { provenance: 'true' } }],
    ['no name', { name: '' }],
    ['no version', { version: undefined }]
  ])('refuses %s', (_case, fields) => {
    const source = JSON.stringify({ name: 'fixture', version: '1.0.0', ...fields })
    expect(() => parseManifest(source, 'pack.tgz')).toThrow('pack.tgz: invalid package manifest')
  })

  test('says where broken JSON comes from', () => {
    expect(() => parseManifest('{', 'pack.tgz')).toThrow('pack.tgz: invalid JSON')
  })

  test('keeps the fields it does not know and nested alternatives', () => {
    const manifest = {
      name: 'fixture',
      version: '1.0.0',
      kalka: { theme: 'dark' },
      exports: { '.': { bun: ['./src/index.ts', null], default: './dist/index.js' }, './own': null }
    }
    expect(parseManifest(JSON.stringify(manifest), 'fixture')).toEqual(manifest)
  })
})

test('entrypoints name the field and the condition that lead to each file', () => {
  const manifest: PackageManifest = {
    name: 'fixture',
    version: '1.0.0',
    main: './main.js',
    types: './main.d.ts',
    bin: { fixture: './cli.js' },
    exports: { './icons/*': { types: './dist/*.d.ts', 'react-native': ['./dist/*.js', null] } }
  }
  expect(entrypointsOf(manifest).map((it) => [it.field, it.condition, it.file])).toEqual([
    ['main', undefined, './main.js'],
    ['types', 'types', './main.d.ts'],
    ['bin.fixture', 'fixture', './cli.js'],
    ['exports["./icons/*"].types', 'types', './dist/*.d.ts'],
    ['exports["./icons/*"]["react-native"][0]', 'react-native', './dist/*.js']
  ])
})

describe('import specifiers', () => {
  test('are the subpaths that name one module', () => {
    expect(importSpecifiers(library)).toEqual(['@kalka/library', '@kalka/library/tools'])
  })

  test('are the package itself when it has no subpaths', () => {
    expect(importSpecifiers({ ...library, exports: './index.js' })).toEqual(['@kalka/library'])
    expect(importSpecifiers({ ...library, exports: { import: './index.js' } })).toEqual([
      '@kalka/library'
    ])
    expect(importSpecifiers({ ...library, exports: undefined })).toEqual([])
  })
})

describe('manifest problems', () => {
  test('are none when everything points into dist', () => {
    expect(messages({ main: './dist/index.js', types: './dist/index.d.ts' })).toEqual([])
  })

  test('are files that the package does not ship', () => {
    expect(messages({ files: [] })).toContain('files: must include dist')
    expect(messages({ exports: { '.': { bun: './src/index.ts' } } })).toEqual([
      'exports["."].bun: target is excluded by files (./src/index.ts)'
    ])
  })

  test('are declarations and sources that a runtime cannot load', () => {
    expect(messages({ main: './dist/index.d.ts' })).toEqual([
      'main: runtime target is a declaration file (./dist/index.d.ts)'
    ])
    expect(messages({ files: ['dist', 'src'], bin: './src/cli.ts' })).toEqual([
      'bin: runtime target is TypeScript (./src/cli.ts)',
      'bin: runtime target points to source (./src/cli.ts)'
    ])
  })

  test('are types that are not declarations', () => {
    expect(messages({ files: ['dist', 'src'], types: './src/index.ts' })).toEqual([
      'types: type target is not a declaration file (./src/index.ts)',
      'types: type target points to source (./src/index.ts)'
    ])
  })

  test('are entrypoints that change on publication', () => {
    expect(messages({ publishConfig: { main: './dist/index.js' } })).toEqual([
      'publishConfig: must not rewrite runtime entrypoints'
    ])
  })
})
