import { expect, test } from 'bun:test'
import { join } from 'node:path'

import { workspaceRoot } from '#fig-tests/helpers/paths'
import { FIGMA_RAW_NODE_FIELD_KEYS } from '#fig/node-change/layer/source'
import ts from 'typescript'

import { parseSchema } from '@kalka/kiwi/schema-runtime'

const FORMAT = join(workspaceRoot(), 'packages/kiwi/src/fig')

/** The fields Figma's format gives a layer. */
async function inSchema(): Promise<string[]> {
  const text = await Bun.file(join(FORMAT, 'schema/fig.kiwi')).text()
  const layer = parseSchema(text).definitions.find(({ name }) => name === 'NodeChange')
  return layer?.fields.map(({ name }) => name) ?? []
}

/** The fields `NodeChange` is made of, all its parts together: the ones Kalka's code can read. */
function inType(): Set<string> {
  const program = ts.createProgram([join(FORMAT, 'records/node-change.ts')], {
    strict: true,
    noEmit: true,
    types: []
  })
  const types = program.getTypeChecker()
  const file = program.getSourceFile(program.getRootFileNames()[0])
  const exported =
    file && types.getSymbolAtLocation(file)?.exports?.get(ts.escapeLeadingUnderscores('NodeChange'))
  if (!exported) throw new Error('NodeChange is declared elsewhere')
  return new Set(
    types
      .getDeclaredTypeOfSymbol(exported)
      .getProperties()
      .map(({ name }) => name)
  )
}

/**
 * These lists change when Figma's format does, or when Kalka starts or stops keeping a field. Look
 * at what moved before updating them: a field that leaves the first list is lost when a file is
 * saved again, and one that joins the second is lost already.
 */
test('every field of a layer is read, kept as it came, or known to be ignored', async () => {
  const fields = await inSchema()
  const read = inType()
  const kept = new Set<string>(FIGMA_RAW_NODE_FIELD_KEYS)

  expect(kept.size).toBe(FIGMA_RAW_NODE_FIELD_KEYS.length)
  expect([...kept].filter((name) => !fields.includes(name))).toEqual([])
  expect([...kept].sort()).toMatchSnapshot('kept as they came')
  expect(fields.filter((name) => !read.has(name) && !kept.has(name)).sort()).toMatchSnapshot(
    'ignored'
  )
})
