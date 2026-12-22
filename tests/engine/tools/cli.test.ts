import { expect, setDefaultTimeout, test } from 'bun:test'

import * as v from 'valibot'

import { runKalkaCLI } from '#tests/helpers/cli'
import { repoPath } from '#tests/helpers/paths'
import { heavy } from '#tests/helpers/test-utils'

setDefaultTimeout(30_000)

const FIXTURE = repoPath('tests/fixtures/gold-preview.fig')
const BLACK = '{ r: 0, g: 0, b: 0, a: 1 }'

/** Runs a script on the fixture with `kalka eval`, and reads what it returned. */
async function evaluate(code: string): Promise<unknown> {
  const { stdout, stderr, exitCode } = await runKalkaCLI([
    'eval',
    FIXTURE,
    '--code',
    code,
    '--json'
  ])
  expect({ exitCode, stderr: exitCode === 0 ? '' : stderr }).toEqual({ exitCode: 0, stderr: '' })
  return JSON.parse(stdout)
}

heavy('scripts that kalka eval runs on a file', () => {
  test.each<[what: string, code: string, returned: object]>([
    [
      'draw a layer',
      `const box = figma.createRectangle()
       Object.assign(box, { name: 'Box', x: 100, y: 200 }).resize(300, 150)
       return box.toJSON()`,
      { name: 'Box', x: 100, y: 200, width: 300, height: 150 }
    ],
    [
      'fill it',
      `const box = figma.createRectangle()
       box.fills = [{ type: 'SOLID', color: ${BLACK.replace('r: 0', 'r: 1')}, opacity: 1, visible: true }]
       return { count: box.fills.length, red: box.fills[0].color.r }`,
      { count: 1, red: 1 }
    ],
    [
      'give it a shadow',
      `const frame = figma.createFrame()
       const shadow = { color: ${BLACK}, offset: { x: 0, y: 4 }, radius: 8, spread: 0 }
       frame.effects = [{ type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', ...shadow }]
       return frame.effects.map(({ type }) => ({ type }))[0]`,
      { type: 'DROP_SHADOW' }
    ],
    [
      'constrain it',
      `const box = figma.createRectangle()
       return box.constraints = { horizontal: 'CENTER', vertical: 'STRETCH' }, box.constraints`,
      { horizontal: 'CENTER', vertical: 'STRETCH' }
    ],
    [
      'lay out a frame',
      `const { layoutMode, itemSpacing, paddingLeft } = Object.assign(figma.createFrame(), {
         layoutMode: 'VERTICAL', itemSpacing: 16, paddingLeft: 20
       })
       return { layoutMode, itemSpacing, paddingLeft }`,
      { layoutMode: 'VERTICAL', itemSpacing: 16, paddingLeft: 20 }
    ],
    [
      'move a layer into a frame',
      `const [frame, box] = [figma.createFrame(), figma.createRectangle()]
       frame.appendChild(box)
       return { inside: box.parent.id === frame.id && frame.children.some(({ id }) => id === box.id) }`,
      { inside: true }
    ],
    [
      'turn a frame into a component',
      `const button = Object.assign(figma.createFrame(), { name: 'Button' })
       const { name, type } = figma.createComponentFromNode(button)
       return { name, type }`,
      { name: 'Button', type: 'COMPONENT' }
    ],
    [
      'copy a layer',
      `const original = Object.assign(figma.createRectangle(), { name: 'Original' })
       original.resize(80, 100)
       const { id, name, width } = original.clone()
       return { another: id !== original.id, name, width }`,
      { another: true, name: 'Original', width: 80 }
    ],
    [
      'group layers and take the group apart',
      `const pair = [figma.createRectangle(), figma.createRectangle()]
       const group = figma.group(pair, figma.currentPage)
       const before = { type: group.type, count: group.children.length }
       figma.ungroup(group)
       return { ...before, left: figma.getNodeById(group.id) }`,
      { type: 'GROUP', count: 2, left: null }
    ]
  ])('%s', async (_, code, returned) => {
    expect(await evaluate(code)).toMatchObject(returned)
  })

  test('read what the file holds', async () => {
    const holds = await evaluate(`
      const [first] = figma.root.children
      figma.currentPage = first
      return {
        page: figma.currentPage.name,
        pages: figma.root.children.length,
        texts: figma.currentPage.findAllWithCriteria({ types: ['TEXT'] }).length,
        variables: figma.getLocalVariables().length,
        collections: figma.getLocalVariableCollections().length
      }`)
    const some = v.pipe(v.number(), v.minValue(1))
    const Holdings = v.object({
      page: v.pipe(v.string(), v.nonEmpty()),
      pages: some,
      texts: some,
      variables: v.number(),
      collections: v.number()
    })
    expect(() => v.assert(Holdings, holds)).not.toThrow()
  })
})
