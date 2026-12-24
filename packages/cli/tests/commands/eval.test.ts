import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#cli-tests/helpers/paths'
import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(120_000)

const PREVIEW = join(FIXTURES, 'gold-preview.fig')
const BLACK = '{ r: 0, g: 0, b: 0, a: 1 }'

const kalka = openTerminal()

/** What a script returns on a new document. */
const evaluate = async (code: string) =>
  kalka.json(['eval', await kalka.document('new.fig'), '--code', code])

describe('a script that kalka eval runs', () => {
  test.each<[what: string, code: string, returned: unknown]>([
    ['returns a number', 'return 42', 42],
    ['returns an object', 'return { a: 1, b: "two" }', { a: 1, b: 'two' }],
    [
      'waits at its top level',
      'await figma.loadFontAsync({ family: "Inter", style: "Regular" }); return "ok"',
      'ok'
    ],
    [
      'returns a layer as data',
      `const box = figma.createRectangle()
       Object.assign(box, { name: 'Box', x: 100, y: 200 }).resize(300, 150)
       return box`,
      { type: 'RECTANGLE', name: 'Box', x: 100, y: 200, width: 300, height: 150 }
    ],
    [
      'returns a list of layers',
      `return ['Frame', 'Rectangle'].map((kind) => Object.assign(figma['create' + kind](), { name: kind }))`,
      [
        { type: 'FRAME', name: 'Frame' },
        { type: 'RECTANGLE', name: 'Rectangle' }
      ]
    ],
    [
      'fills a layer',
      `const box = figma.createRectangle()
       box.fills = [{ type: 'SOLID', color: ${BLACK.replace('r: 0', 'r: 1')}, opacity: 1, visible: true }]
       return { count: box.fills.length, red: box.fills[0].color.r }`,
      { count: 1, red: 1 }
    ],
    [
      'gives it a shadow',
      `const frame = figma.createFrame()
       const shadow = { color: ${BLACK}, offset: { x: 0, y: 4 }, radius: 8, spread: 0 }
       frame.effects = [{ type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', ...shadow }]
       return frame.effects.map(({ type }) => type)`,
      ['DROP_SHADOW']
    ],
    [
      'constrains it',
      `const box = figma.createRectangle()
       return box.constraints = { horizontal: 'CENTER', vertical: 'STRETCH' }, box.constraints`,
      { horizontal: 'CENTER', vertical: 'STRETCH' }
    ],
    [
      'lays out a frame',
      `const frame = figma.createFrame()
       frame.layoutMode = 'VERTICAL'
       frame.paddingTop = frame.paddingBottom = 16
       const { layoutMode, itemSpacing, paddingTop } = Object.assign(frame, { itemSpacing: 8 })
       return { layoutMode, itemSpacing, paddingTop }`,
      { layoutMode: 'VERTICAL', itemSpacing: 8, paddingTop: 16 }
    ],
    [
      'writes text',
      `const text = Object.assign(figma.createText(), { characters: 'Hello', fontSize: 24 })
       return [text.characters, text.fontSize]`,
      ['Hello', 24]
    ],
    [
      'moves a layer into a frame',
      `const [frame, box] = [figma.createFrame(), figma.createRectangle()]
       frame.appendChild(box)
       return box.parent.id === frame.id && frame.children.some(({ id }) => id === box.id)`,
      true
    ],
    [
      'turns a frame into a component',
      `const button = Object.assign(figma.createFrame(), { name: 'Button' })
       const { name, type } = figma.createComponentFromNode(button)
       return { name, type }`,
      { name: 'Button', type: 'COMPONENT' }
    ],
    [
      'copies a layer',
      `const original = Object.assign(figma.createRectangle(), { name: 'Original' })
       original.resize(80, 100)
       const { id, name, width } = original.clone()
       return { another: id !== original.id, name, width }`,
      { another: true, name: 'Original', width: 80 }
    ],
    [
      'groups layers and takes the group apart',
      `const pair = [figma.createRectangle(), figma.createRectangle()]
       const group = figma.group(pair, figma.currentPage)
       const before = { type: group.type, count: group.children.length }
       figma.ungroup(group)
       return { ...before, left: figma.getNodeById(group.id) }`,
      { type: 'GROUP', count: 2, left: null }
    ],
    [
      'reads a layout that follows a variable it changed',
      `const spacing = figma.createVariableCollection('Spacing')
       const padding = figma.createVariable('Padding', 'FLOAT', spacing.id, 10)
       const [frame, box] = [figma.createFrame(), figma.createRectangle()]
       Object.assign(frame, {
         layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO'
       })
       box.resize(5, 5)
       frame.appendChild(box)
       figma.bindVariable(frame.id, 'paddingLeft', padding.id)
       figma.setVariableValue(padding.id, spacing.defaultModeId, 20)
       return { padding: frame.paddingLeft, width: frame.width, x: box.x }`,
      { padding: 20, width: 25, x: 20 }
    ]
  ])('%s', async (_what, code, returned) => {
    const result = await evaluate(code)
    if (typeof returned === 'object' && returned !== null) expect(result).toMatchObject(returned)
    else expect(result).toBe(returned)
  })

  test('measures the text it writes, with its line breaks and wrapping', async () => {
    const heights = await evaluate(`
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
      const write = (characters) => Object.assign(figma.createText(), { characters })
      const paragraph = write('A paragraph that wraps over several lines')
      paragraph.resize(80, 20)
      paragraph.textAutoResize = 'HEIGHT'
      return [write('one'), write('one\\ntwo\\nthree'), paragraph].map(({ height }) => height)`)
    const [line, ...taller] = heights as number[]
    expect(line).toBeGreaterThan(0)
    for (const height of taller) expect(height).toBeGreaterThan(line * 2)
  })

  test('reads what a real file holds', async () => {
    const holds = await kalka.json(
      ['eval', PREVIEW, '--stdin'],
      `const { name, children } = figma.currentPage
       const texts = figma.currentPage.findAllWithCriteria({ types: ['TEXT'] })
       const found = figma.currentPage.findAll((layer) => layer.type === 'TEXT')
       return {
         page: name,
         pages: figma.root.children.length > 0,
         first: figma.getNodeById(children[0].id).name === children[0].name,
         texts: texts.length > 0 && texts.length === found.length,
         variables: figma.getLocalVariables().length >= figma.getLocalVariableCollections().length
       }`
    )
    expect(holds).toEqual({
      page: expect.stringMatching(/./),
      pages: true,
      first: true,
      texts: true,
      variables: true
    })
  })

  test('prints nothing when it returns nothing', async () => {
    const file = await kalka.document('new.fig')
    expect(await kalka.print(['eval', file, '-c', 'const frame = figma.createFrame()'])).toBe('')
  })

  test.each([
    ['cannot be read', ['--code', 'return {{{'], /./],
    ['throws', ['--code', 'throw new Error("boom")'], /boom/],
    ['is missing', [], /code/]
  ])('ends the run with an error when it %s', async (_what, options, message) => {
    const file = await kalka.document('new.fig')
    expect(await kalka.refusal(['eval', file, ...options])).toMatch(message)
  })

  test('saves its edits laid out, though it never read them back', async () => {
    // A hugging badge whose label a property shortens: its saved width fits the new label.
    const script = `
      const badge = Object.assign(figma.createComponent(), {
        name: 'Badge', layoutMode: 'HORIZONTAL', paddingLeft: 10, paddingRight: 10,
        primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO'
      })
      const label = Object.assign(figma.createText(), { characters: 'Placeholder' })
      badge.appendChild(label)
      const property = badge.addComponentProperty('Label', 'TEXT', 'Placeholder')
      label.componentPropertyReferences = { characters: property }
      const short = Object.assign(badge.createInstance(), { name: 'Short' })
      short.setProperties({ [property]: '2' })`
    const file = await kalka.document('new.fig')
    await kalka.print(['eval', file, '--stdin', '-o', 'badge.fig', '-q'], script)

    const saved = [...(await kalka.read('badge.fig')).getAllNodes()]
    const widths = ['Short', 'Badge'].map((name) => {
      const layer = saved.find((candidate) => candidate.name === name)
      const label = saved.find(({ id }) => id === layer?.childIds[0])
      return { layer: layer?.width ?? 0, label: label?.width ?? 0 }
    })
    const [short, badge] = widths
    expect(short.label).toBeGreaterThan(0)
    expect(short.layer).toBeLessThan(badge.layer)
    expect(short.label).toBeLessThan(badge.label)
  })
})
