import { describe, expect, test } from 'bun:test'

import { openSheet, paint, SILVER, SKY, suggestedBy, WHITE } from '#core-tests/helpers/lint'

import { createLinter } from '@kalka/core/lint'
import { imageDescriptionChange, type SceneNode } from '@kalka/scene-graph'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

test('a rule or a preset has to exist, except to turn it off', () => {
  expect(() => createLinter({ preset: 'recommended', rules: ['made-up'] })).toThrow('made-up')
  expect(() => createLinter({ preset: 'made-up' })).toThrow('made-up')
  expect(() => createLinter({ config: { rules: { 'made-up': 'off' } } })).not.toThrow()
})

test('what is wrong in a component is not said again for its instances', () => {
  const { graph, pageId, draw, found } = openSheet()
  const badge = draw('COMPONENT', { name: 'Badge' })
  const label = draw('TEXT', { text: 'New', fontSize: 9 }, badge.id)
  expect(graph.createInstance(badge.id, pageId)?.childIds).toHaveLength(1)
  expect(found('min-text-size')).toEqual([label.id])
})

test('only the first layer too deep in others is reported', () => {
  const { draw, check } = openSheet()
  const nested: SceneNode[] = []
  while (nested.length < 9) nested.push(draw('FRAME', {}, nested.at(-1)?.id))
  expect(check('no-deeply-nested')).toMatchObject([
    { nodeId: nested[6].id, data: { depth: 7, maxDepth: 6 } }
  ])
})

describe('a color that is not bound', () => {
  test('is reported when a variable has it', () => {
    const { draw, check, colorVariable } = openSheet()
    const variableId = colorVariable('Sky/500', SKY)
    const card = draw('RECTANGLE', { fills: [paint(SKY)] })
    draw('RECTANGLE', { fills: [paint(SILVER)] })
    const [{ nodeId, data }, ...others] = check('no-hardcoded-colors')
    expect(others).toHaveLength(0)
    expect(nodeId).toBe(card.id)
    expect(data).toEqual({
      paint: 'fill',
      index: 0,
      color: '#3B82F5',
      variableId,
      variableName: 'Sky/500'
    })
  })

  test('is fine in a document without variables', () => {
    const { draw, found } = openSheet()
    draw('RECTANGLE', { fills: [paint(SKY)] })
    expect(found('no-hardcoded-colors')).toEqual([])
  })
})

describe('the contrast of a text', () => {
  test('is that of the color of its variable', () => {
    const { graph, draw, check, colorVariable } = openSheet()
    const card = draw('FRAME', { fills: [paint(WHITE)] })
    const label = draw('TEXT', { text: 'Hello', fills: [paint(BLACK)] }, card.id)
    graph.bindVariable(label.id, 'fills/0/color', colorVariable('Muted', SILVER))
    const data = { minRatio: 4.5, foreground: '#CCCCCC', background: '#FFFFFF' }
    expect(check('color-contrast')).toMatchObject([{ nodeId: label.id, data }])
  })

  test('is with all that shows behind it, and unknown over a gradient', () => {
    const { draw, found } = openSheet()
    const night = { r: 0.05, g: 0.06, b: 0.15, a: 1 }
    const dusk = { r: 0.2, g: 0.2, b: 0.3, a: 1 }
    const hero = draw('FRAME', { fills: [paint(night)] })
    const veil = draw('FRAME', { fills: [paint(WHITE, 0.05)] }, hero.id)
    draw('TEXT', { text: 'Clear', fills: [paint(WHITE)] }, veil.id)
    const dim = draw('TEXT', { text: 'Dim', fills: [paint(dusk)] }, veil.id)
    const gradientStops = [WHITE, SILVER].map((color, position) => ({ color, position }))
    const button = draw(
      'FRAME',
      { fills: [{ ...paint(WHITE), type: 'GRADIENT_LINEAR', gradientStops }] },
      hero.id
    )
    draw('TEXT', { text: 'Unknown', fills: [paint(night)] }, button.id)
    expect(found('color-contrast')).toEqual([dim.id])
  })
})

describe('something to tap', () => {
  const control = (name: string, width: number, height: number) => ({ name, width, height })

  test('has to be large enough, unless it is in something else to tap', () => {
    const { draw, check } = openSheet()
    const button = draw('FRAME', control('Button', 120, 48))
    draw('FRAME', control('Close button', 16, 16), button.id)
    const chip = draw('FRAME', control('Chip', 60, 24))
    expect(check('touch-target-size')).toMatchObject([
      { nodeId: chip.id, data: { width: 60, height: 24, minSize: 44 } }
    ])
  })

  test('is known by a whole word of its name, which an icon does not have', () => {
    const { draw, found } = openSheet()
    draw('RECTANGLE', control('Rectangle', 1, 80))
    draw('FRAME', control('Tablet preview', 20, 20))
    draw('FRAME', control('Icon', 16, 16))
    const numbered = draw('FRAME', control('IconButton2', 32, 32))
    expect(found('touch-target-size')).toEqual([numbered.id])
  })

  test('can be smaller in the Recommended preset, as WCAG asks for AA, than in Strict', () => {
    const { graph, pageId, draw } = openSheet()
    const input = draw('FRAME', control('Input', 320, 40))
    const chip = draw('FRAME', control('Chip', 60, 20))
    const [recommended, strict] = ['recommended', 'strict'].map((preset) => {
      const linter = createLinter({ preset, rules: ['touch-target-size'] })
      return linter.lintGraph(graph, [pageId]).messages.map(({ nodeId }) => nodeId)
    })
    expect(recommended).toEqual([chip.id])
    expect(strict).toEqual([input.id, chip.id])
  })
})

describe('small spaced capitals over a heading', () => {
  const RULE = 'tracked-caps-eyebrow'
  const line = { width: 600, height: 20 }
  const capitals = { ...line, textCase: 'UPPER', fontSize: 12, letterSpacing: 1.8 } as const
  const heading = { ...line, text: 'Built for crews', fontSize: 48 }

  /** A section with these texts, one after the other. */
  function drawSection(
    sheet: ReturnType<typeof openSheet>,
    texts: Array<Partial<SceneNode>>,
    layoutMode: SceneNode['layoutMode'] = 'VERTICAL'
  ) {
    const section = sheet.draw('FRAME', { width: 800, height: 400, layoutMode })
    return texts.map((fields) => sheet.draw('TEXT', { text: 'Our process', ...fields }, section.id))
  }

  test('are reported', () => {
    const sheet = openSheet()
    const [label] = drawSection(sheet, [capitals, heading])
    expect(sheet.found(RULE)).toEqual([label.id])
  })

  test('are reported when typed so, and each in a frame of its own', () => {
    const { draw, found } = openSheet()
    const section = draw('FRAME', { width: 800, height: 400, layoutMode: 'VERTICAL' })
    const [first, second] = [20, 60].map((height) => draw('FRAME', { ...line, height }, section.id))
    const typed = { ...capitals, textCase: 'ORIGINAL', text: 'CASE STUDY' } as const
    const label = draw('TEXT', typed, first.id)
    draw('TEXT', heading, second.id)
    expect(found(RULE)).toEqual([label.id])
  })

  test('are fine if not spaced, over a paragraph, or beside a figure', () => {
    const sheet = openSheet()
    drawSection(sheet, [{ ...capitals, letterSpacing: 0 }, heading])
    drawSection(sheet, [capitals, { ...line, text: 'We answer within a day.', fontSize: 16 }])
    drawSection(sheet, [capitals, { ...heading, text: '48' }], 'HORIZONTAL')
    expect(sheet.found(RULE)).toEqual([])
  })
})

describe('the letters and lines of a heading', () => {
  const RULE = 'heading-tracking'

  test('are not closer than what is suggested', () => {
    const { draw, check } = openSheet()
    const tight = draw('TEXT', { text: 'Freight', fontSize: 100, letterSpacing: -6, height: 100 })
    const lines = { fontSize: 80, lineHeight: 64 }
    const wrapped = draw('TEXT', { ...lines, text: 'Two lines of display type', height: 128 })
    // One line has nothing to be close to.
    draw('TEXT', { ...lines, text: 'One line', height: 64 })
    expect(suggestedBy(check(RULE))).toEqual([
      { nodeId: tight.id, fix: { kind: 'set', changes: { letterSpacing: -3 } } },
      { nodeId: wrapped.id, fix: { kind: 'set', changes: { lineHeight: 76 } } }
    ])
  })

  test('can be that close, and those of small text are not looked at', () => {
    const { draw, found } = openSheet()
    draw('TEXT', { text: 'Heading', fontSize: 64, letterSpacing: -1.92, height: 64 })
    draw('TEXT', { text: 'Body', fontSize: 16, letterSpacing: -1 })
    expect(found(RULE)).toEqual([])
  })
})

test('an image is broken when it is from nowhere that can be reached', () => {
  const { draw, check } = openSheet()
  const photo = { width: 400, height: 300 }
  const from = (value: string) => ({
    ...photo,
    pluginData: [{ pluginId: 'kalka-dom-css', key: 'image-source-url', value }]
  })
  const broken = draw('FRAME', from('hero.jpg'))
  draw('FRAME', from('https://example.com/a.jpg'))
  const fill = { ...paint(WHITE), type: 'IMAGE', imageHash: 'abc', imageScaleMode: 'FILL' } as const
  draw('FRAME', { ...photo, fills: [fill] })
  expect(check('broken-image')).toMatchObject([{ nodeId: broken.id, data: { source: 'hero.jpg' } }])
})

describe('a glow', () => {
  const button = { name: 'Primary button', width: 160, height: 48 }
  const glow = (alpha: number, { color = SKY, radius = 24 } = {}): Partial<SceneNode> => ({
    effects: [
      {
        type: 'DROP_SHADOW',
        color: { ...color, a: alpha },
        offset: { x: 0, y: 8 },
        radius,
        spread: 0,
        visible: true
      }
    ]
  })

  test('is reported on a button, known by its tag or its name', () => {
    const { draw, check } = openSheet()
    const tagged = draw('FRAME', { ...button, name: 'Start', htmlTag: 'button', ...glow(0.4) })
    const named = draw('FRAME', { ...button, name: 'CTA', ...glow(0.4) })
    expect(check('button-glow')).toMatchObject(
      [tagged, named].map(({ id }) => ({ nodeId: id, data: { radius: 24 } }))
    )
  })

  test('is not a gray shadow, nor a sharp one, nor that of a card', () => {
    const { draw, found } = openSheet()
    draw('FRAME', { ...button, ...glow(0.2, { color: BLACK }) })
    draw('FRAME', { ...button, ...glow(1, { radius: 0 }) })
    draw('FRAME', { name: 'Project', htmlTag: 'a', width: 400, height: 320, ...glow(0.4) })
    expect(found('button-glow')).toEqual([])
  })
})

test('large text needs less contrast than small text, unless a part of it is small', () => {
  const { draw, found } = openSheet()
  const grey = { r: 0.55, g: 0.55, b: 0.55, a: 1 }
  const card = draw('FRAME', { fills: [paint(WHITE)] })
  const label = (fields: Partial<SceneNode>) =>
    draw('TEXT', { text: 'Large and small', fills: [paint(grey)], ...fields }, card.id).id
  label({ fontSize: 32, fontWeight: 400 })
  label({ fontSize: 20, fontWeight: 700 })
  const light = label({ fontSize: 20, fontWeight: 400 })
  const styleRuns = [{ start: 10, length: 5, style: { fontSize: 14 } }]
  const mixed = label({ fontSize: 32, fontWeight: 400, styleRuns })
  expect(found('color-contrast')).toEqual([light, mixed])
})

describe('small controls side by side', () => {
  const RULE = 'touch-target-spacing'
  const button = (name: string, x: number, width = 32) => ({ name, x, width, height: 32 })

  test('are apart enough for a finger', () => {
    const { draw, check } = openSheet()
    const layout = { name: 'Toolbar', layoutMode: 'HORIZONTAL', itemSpacing: 4 } as const
    const bar = draw('FRAME', layout)
    draw('FRAME', button('Like button', 0), bar.id)
    draw('FRAME', button('Share button', 36), bar.id)
    draw('FRAME', button('Save button', 80), bar.id)
    const found = check(RULE)
    expect(found).toMatchObject([{ nodeId: bar.id, data: { gap: 4, minGap: 8 } }])
    const fix = { kind: 'set', changes: { itemSpacing: 8 } } as const
    expect(suggestedBy(found)).toEqual([{ nodeId: bar.id, fix }])
  })

  test('can touch, be tabs, or be as wide as a finger', () => {
    const { draw, found } = openSheet()
    const holding = (name: string, ...controls: ReturnType<typeof button>[]) => {
      const holder = draw('FRAME', { name })
      for (const control of controls) draw('FRAME', control, holder.id)
      return holder.id
    }
    holding('Joined', button('Bold button', 0), button('Italic button', 32))
    holding('Tabs', button('Day tab', 0), button('Week tab', 34))
    holding('Wide', button('Cancel button', 0, 80), button('Save button', 84, 80))
    holding('Icons', button('Heart', 0), button('Star', 36))
    const close = holding('Pager', button('Back button', 0), button('Next button', 36))
    expect(found(RULE)).toEqual([close])
  })
})

test('an image says what it shows, or that it only decorates', () => {
  const { graph, draw, found, now } = openSheet()
  const picture = { ...paint(WHITE), type: 'IMAGE', imageHash: 'boat' } as const
  const photo = draw('RECTANGLE', { fills: [picture] })
  const hero = draw('FRAME', { fills: [picture] })
  draw('TEXT', { text: 'Over a picture' }, hero.id)
  const texture = draw('RECTANGLE', { fills: [picture] })
  expect(found('image-description')).toEqual([photo.id, texture.id])
  graph.updateNode(photo.id, imageDescriptionChange(now(photo), 'A boat at sea'))
  graph.updateNode(texture.id, imageDescriptionChange(now(texture), ''))
  expect(found('image-description')).toEqual([])
})

describe('the order layers are read in', () => {
  const RULE = 'reading-order'
  const text = (words: string, x: number, y: number) =>
    ({ name: words, text: words, x, y, width: 100, height: 20 }) as const

  test('is put right without moving anything over anything else', () => {
    const { draw, check, apply, now } = openSheet()
    const screen = draw('FRAME', { name: 'Screen' })
    const place = (type: SceneNode['type'], fields: Partial<SceneNode>) =>
      draw(type, fields, screen.id).id
    const back = place('RECTANGLE', { name: 'Back', width: 400, height: 400 })
    const footer = place('TEXT', { ...text('Footer', 0, 300), width: 400 })
    const title = place('TEXT', text('Title', 0, 0))
    const [right, left] = [
      place('TEXT', text('Right', 200, 100)),
      place('TEXT', text('Left', 0, 100))
    ]
    const [{ nodeId, data, fix }] = check(RULE)
    expect({ nodeId, data }).toEqual({ nodeId: screen.id, data: { layer: 'Title' } })
    const childIds = [back, title, left, right, footer]
    if (!fix) throw new Error('No fix')
    expect(apply([{ nodeId, fix }])).toBe(1)
    expect(now(screen).childIds).toEqual(childIds)
    expect(check(RULE)).toEqual([])
    expect(apply([{ nodeId, fix }])).toBe(0)
  })

  test('goes down a column before the next, and says nothing of drawings', () => {
    const { draw, found } = openSheet()
    const columns = draw('FRAME', { name: 'Columns' })
    for (const x of [0, 200])
      for (const y of [0, 40]) draw('TEXT', text(`${x} ${y}`, x, y), columns.id)
    const drawing = draw('FRAME', { name: 'Drawing' })
    for (const y of [40, 0]) draw('RECTANGLE', { y, width: 20, height: 20 }, drawing.id)
    expect(found(RULE)).toEqual([])
  })

  test('is from the right where the text is', () => {
    const { draw, found } = openSheet()
    const row = draw('FRAME', { name: 'Row', layoutDirection: 'RTL' })
    draw('TEXT', text('First', 200, 0), row.id)
    draw('TEXT', text('Second', 0, 0), row.id)
    expect(found(RULE)).toEqual([])
  })
})
