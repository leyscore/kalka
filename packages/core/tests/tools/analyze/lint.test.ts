import { expect, test } from 'bun:test'

import { Agent } from '#core-tests/helpers/agent'

const rules = ['pixel-perfect', 'consistent-radius']

/** A document with a card between two pixels, which is safe to fix, and with an odd radius. */
function drawCard() {
  const agent = new Agent()
  const { id } = agent.graph.createNode('FRAME', agent.pageId, {
    x: 0.5,
    width: 200,
    height: 100,
    cornerRadius: 10
  })
  return { agent, id }
}

test('an agent is told what is wrong and what would fix it, which changes nothing', () => {
  const { agent, id } = drawCard()
  expect(agent.run('lint', { rules })).toMatchObject({
    info: 2,
    fixable: 1,
    issues: [
      { rule: 'pixel-perfect', node_id: id, fix: { kind: 'set', changes: { x: 1 } } },
      {
        rule: 'consistent-radius',
        node_id: id,
        suggestions: [{ kind: 'set', changes: { cornerRadius: 12 } }]
      }
    ]
  })
  expect(agent.layer(id)).toMatchObject({ x: 0.5, cornerRadius: 10 })
})

test('an agent makes the safe fixes, and the others when it says so', () => {
  const { agent, id } = drawCard()
  const left = (info: number) => ({ applied: 1, remaining: { errors: 0, warnings: 0, info } })

  expect(agent.run('lint_fix', { rules })).toEqual(left(1))
  expect(agent.layer(id)).toMatchObject({ x: 1, cornerRadius: 10 })

  expect(agent.run('lint_fix', { rules, suggestions: true })).toEqual(left(0))
  expect(agent.layer(id)).toMatchObject({ x: 1, cornerRadius: 12 })
})

test('an agent cannot check a rule that does not exist', () => {
  expect(() => new Agent().run('lint', { rules: ['be-nice'] })).toThrow()
})
