import { expect, test } from 'bun:test'

import { toolAnnotations } from '../../src/tool/annotations'

const exportSVG = { name: 'export_svg', effect: 'read' as const, capabilities: [] }

test('an export is a read until the server can write its result to a file', () => {
  expect(toolAnnotations(exportSVG).readOnlyHint).toBe(true)
  const writing = toolAnnotations(exportSVG, { writesFiles: true })
  // Writing to a path replaces a file already there.
  expect([writing.readOnlyHint, writing.destructiveHint]).toEqual([false, true])
})

test('importing design tokens may overwrite variables with the same names', () => {
  const tokens = toolAnnotations({
    name: 'import_design_tokens',
    effect: 'write',
    capabilities: []
  })
  const svg = toolAnnotations({ name: 'import_svg', effect: 'write', capabilities: [] })
  expect([tokens.destructiveHint, svg.destructiveHint]).toEqual([true, false])
})
