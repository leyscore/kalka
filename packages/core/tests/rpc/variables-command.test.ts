import { expect, test } from 'bun:test'

import { executeRPCCommand } from '@kalka/core/rpc'
import { SceneGraph } from '@kalka/scene-graph'

/** What the command answers for a document with a color and a length. */
async function tokens(options: Record<string, string>): Promise<unknown> {
  const graph = new SceneGraph()
  const { id } = graph.createCollection('Brand')
  graph.createVariable('Ink', 'COLOR', id, { r: 0, g: 0, b: 1, a: 1 })
  graph.createVariable('Margin', 'FLOAT', id, 24)
  return executeRPCCommand(graph, 'tokens', options)
}

test('the tokens command writes the variables of one type as CSS', async () => {
  expect(await tokens({ format: 'css', type: 'color' })).toEqual({
    css: ':root {\n  --color-ink: #0000FF;\n}\n',
    tokenCount: 1,
    issues: []
  })
})

test('the tokens command writes the files of the design tokens standard', async () => {
  expect(await tokens({ format: 'dtcg' })).toMatchObject({
    files: expect.arrayContaining([expect.objectContaining({ path: 'tokens.resolver.json' })])
  })
})

test.each([
  [{ format: 'less' }, 'Unknown token format: less. Use css, tailwind, or dtcg.'],
  [{ type: 'date' }, 'Unknown variable type: date. Use COLOR, FLOAT, STRING, BOOLEAN.']
])('the tokens command says what it takes instead of %p', async (options, message) => {
  await expect(tokens(options)).rejects.toThrow(message)
})
