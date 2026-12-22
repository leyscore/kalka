import { expect, test } from 'bun:test'

import { publishedManifest } from '#release/manifest'

import type { PackageManifest } from '@kalka/package-artifacts-tools'

const manifest: PackageManifest = {
  name: '@fixture/library',
  version: '1.0.0',
  exports: { '.': { bun: './src/index.ts', import: './dist/index.js' } }
}

test('consumers get real versions and no development fields', () => {
  const source: PackageManifest = {
    ...manifest,
    scripts: { build: 'tsdown' },
    dependencies: { '@fixture/data': 'workspace:*', valibot: '^1.5.0' },
    peerDependencies: { '@fixture/theme': 'workspace:^' },
    devDependencies: { '@fixture/tests': 'workspace:*' },
    publishConfig: { access: 'public', exports: manifest.exports, tag: 'next' }
  }
  const before = structuredClone(source)
  expect(publishedManifest(source, '2.1.0')).toEqual({
    ...manifest,
    tag: 'next',
    dependencies: { '@fixture/data': '^2.1.0', valibot: '^1.5.0' },
    peerDependencies: { '@fixture/theme': '^2.1.0' }
  })
  expect(source).toEqual(before)
})

test.each([
  ['access', { access: 'restricted' as const }],
  ['provenance', { provenance: false }],
  ['registry', { registry: 'https://npm.invalid/' }]
])('a manifest cannot change the %s of the release', (field, publishConfig) => {
  expect(() => publishedManifest({ ...manifest, publishConfig }, '1.0.0')).toThrow(
    `publishConfig.${field} conflicts with the public npm release policy`
  )
})

test.each([
  ['exports', { exports: './other.js' }],
  ['bin', { bin: './cli.js' }]
])('publishing cannot rewrite %s', (field, publishConfig) => {
  expect(() => publishedManifest({ ...manifest, publishConfig }, '1.0.0')).toThrow(
    `publishConfig must not rewrite ${field}`
  )
})
