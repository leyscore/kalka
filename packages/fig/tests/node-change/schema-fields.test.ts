import { expect, test } from 'bun:test'
import { join } from 'node:path'

import { workspaceRoot } from '#fig-tests/helpers/paths'
import { FIGMA_RAW_NODE_FIELD_KEYS } from '#fig/node-change/convert'
import ts from 'typescript'

import { parseSchema } from '@kalka/kiwi/schema-runtime'

const FORMAT = join(workspaceRoot(), 'packages/kiwi/src/fig')

/** The fields Figma's format gives a layer. */
async function inSchema(): Promise<string[]> {
  const text = await Bun.file(join(FORMAT, 'schema/fig.kiwi')).text()
  const layer = parseSchema(text).definitions.find(({ name }) => name === 'NodeChange')
  return layer?.fields.map(({ name }) => name) ?? []
}

/** The fields `NodeChange` declares, which are the ones Kalka's code can read. */
async function inType(): Promise<Set<string>> {
  const path = join(FORMAT, 'codec.ts')
  const source = ts.createSourceFile(path, await Bun.file(path).text(), ts.ScriptTarget.Latest)
  const type = source.statements.find(
    (statement) => ts.isInterfaceDeclaration(statement) && statement.name.text === 'NodeChange'
  )
  if (!type || !ts.isInterfaceDeclaration(type)) throw new Error('NodeChange is declared elsewhere')
  return new Set(
    type.members.flatMap(({ name }) => (name && ts.isIdentifier(name) ? name.text : []))
  )
}

/**
 * These lists change when Figma's format does, or when Kalka starts or stops keeping a field. Look
 * at what moved before updating them: a field that leaves the first list is lost when a file is
 * saved again, and one that joins the second is lost already.
 */
test('every field of a layer is read, kept as it came, or known to be ignored', async () => {
  const [fields, read] = await Promise.all([inSchema(), inType()])
  const kept = new Set<string>(FIGMA_RAW_NODE_FIELD_KEYS)

  expect(kept.size).toBe(FIGMA_RAW_NODE_FIELD_KEYS.length)
  expect([...kept].filter((name) => !fields.includes(name))).toEqual([])
  expect([...kept].sort()).toMatchSnapshot('kept as they came')
  expect(fields.filter((name) => !read.has(name) && !kept.has(name)).sort()).toMatchSnapshot(
    'ignored'
  )
})
