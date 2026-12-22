import { expect, test } from 'bun:test'

import { parseManifest } from '#visual/document/manifest'

const target = { page: 'Foundations', node: 'Effects', figmaNodeId: '1:2' }
const manifest = { document: '/tmp/design.fig', appURL: 'http://localhost:1420/' }
const read = (content: unknown) => parseManifest(JSON.stringify(content))

test('reads targets and fills in what they leave out', () => {
  const { targets } = read({ ...manifest, targets: [{ ...target, expectedWidth: 2080 }] })
  expect(targets).toEqual([
    {
      ...target,
      expectedWidth: 2080,
      scale: 1,
      fuzz: '2%',
      maximumDifferentPercent: 10,
      minimumPageRoots: 1
    }
  ])
})

test.each([
  ['a missing address', { document: '/tmp/a.fig', targets: [] }, 'appURL'],
  ['a blank document', { ...manifest, document: ' ', targets: [] }, 'document'],
  ['no targets', manifest, 'targets'],
  ['a target that is no object', { ...manifest, targets: [null] }, 'targets.0'],
  ['a scale in quotes', { ...manifest, targets: [{ ...target, scale: '2' }] }, 'targets.0.scale']
])('refuses %s and names the field', (_problem, content, field) => {
  expect(() => read(content)).toThrow(`  ${field}: `)
})
