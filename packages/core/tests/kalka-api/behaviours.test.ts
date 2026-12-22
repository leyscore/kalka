import { expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { compileScript } from '@kalka/core/tools'
import { readBehaviour, SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Two variants of a switch, one of which has a frame for its thumb, in the names of a script. */
const SWITCH = `
  const [off, on] = ['Off', 'On'].map((state) => {
    const variant = figma.createComponent()
    variant.name = 'State=' + state
    return variant
  })
  const thumb = figma.createFrame()
  thumb.name = 'Thumb'
  off.appendChild(thumb)
  const set = figma.combineAsVariants([off, on], figma.currentPage)
`

/** Runs a script after the one above: what it returns, and the set as it is then. */
async function run(script: string): Promise<{ answer: unknown; set: SceneNode }> {
  const graph = new SceneGraph()
  const answer = await compileScript(SWITCH + script)(new FigmaAPI(graph))
  const set = [...graph.getAllNodes()].find(({ type }) => type === 'COMPONENT_SET')
  if (!set) throw new Error('The script made no set')
  return { answer, set }
}

test('a script says what a component does with the names of its properties and slots', async () => {
  const { answer, set } = await run(`
    const { spec, missing } = kalka
      .setBehaviour(set, 'switch')
      .bindValue('value', 'State')
      .bindPart('thumb', thumb)
    return { spec, missing }
  `)
  const value = { property: 'State', on: 'On', off: 'Off' }
  expect(answer).toEqual({
    spec: { kind: 'switch', values: { value }, parts: { thumb: 'Thumb' } },
    missing: []
  })
  expect(readBehaviour(set)?.kind).toBe('switch')
})

test('a variant does what its set does, until a script takes that away and nothing else', async () => {
  const { answer, set } = await run(`
    kalka.setBehaviour(set, { kind: 'switch', values: { value: 'State' } })
    const { kind } = kalka.getBehaviour(on)
    kalka.getBehaviour(set).remove()
    return { kind, after: kalka.getBehaviour(set), kinds: kalka.behaviourKinds.length }
  `)
  expect(answer).toEqual({ kind: 'switch', after: null, kinds: 15 })
  expect(readBehaviour(set)).toBeNull()
  expect(set.componentPropertyDefinitions).toMatchObject([{ name: 'State', type: 'VARIANT' }])
})

test('a script that names a property wrong is told those there are', async () => {
  const wrong = run(`kalka.setBehaviour(set, { kind: 'switch', values: { value: 'Power' } })`)
  await expect(wrong).rejects.toThrow('named "Power"; the component has "State"')
})
