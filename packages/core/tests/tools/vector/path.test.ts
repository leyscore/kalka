import { expect, test } from 'bun:test'

import { Agent } from '#core-tests/helpers/agent'

const [START, END] = [
  { x: 0, y: 0 },
  { x: 12, y: 5 }
]

/** Gives a vector the path that is written there; tells the answer and the points before and after. */
function setPath(path: string) {
  const agent = new Agent()
  const { id } = agent.graph.createNode('VECTOR', agent.pageId)
  const points = () => structuredClone(agent.layer(id).vectorNetwork)
  const before = points()
  const answer = agent.run('path_set', { id, path })
  return { id, answer, before, after: points() }
}

test('an agent draws a line with two points, whose tangents and regions go without saying', () => {
  const { id, answer, after } = setPath(
    JSON.stringify({ vertices: [START, END], segments: [{ start: 0, end: 1 }] })
  )
  const straight = { tangentStart: START, tangentEnd: START }
  expect(answer).toEqual({ id })
  expect(after).toEqual({
    vertices: [START, END],
    segments: [{ start: 0, end: 1, ...straight }],
    regions: []
  })
})

test.each([
  ['{"vertices": [', 'Invalid VectorNetwork JSON'],
  ['"a line"', 'Invalid VectorNetwork: network must be an object'],
  [
    JSON.stringify({ vertices: [START, END], segments: [{ start: 0, end: 7 }] }),
    'Invalid VectorNetwork: segment[0]: end index 7 out of range'
  ],
  [
    JSON.stringify({
      vertices: [START, END],
      segments: [{ start: 0, end: 1, tangentStart: { x: null, y: 0 } }]
    }),
    'Invalid VectorNetwork: segment[0]: tangentStart must contain finite x and y numbers'
  ]
])('an agent that writes %s is told what is wrong, and the path stays', (path, error) => {
  const { answer, before, after } = setPath(path)
  expect(answer).toEqual({ error })
  expect(after).toEqual(before)
})
