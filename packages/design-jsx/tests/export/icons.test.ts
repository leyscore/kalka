import { expect, test } from 'bun:test'

import { sceneNodeToJSX } from '#design-jsx/index'

import { iconGlyph, SceneGraph, withIcon, withIconTint } from '@kalka/scene-graph'

import { BLACK, draw, paint } from '../helpers/jsx'

/** Places the icon `lucide:bell` as the app does: a frame that has its name, and its path. */
function place({ color = BLACK, name = 'bell' } = {}) {
  const graph = new SceneGraph()
  const size = { width: 20, height: 20 }
  const outline = { name: 'outline', ...size, fills: [paint(color)] }
  const { id } = draw(graph, ['FRAME', { name, ...size }, ['VECTOR', outline]])
  const [path] = graph.getChildren(id)
  graph.updateNode(path.id, { pluginData: withIconTint(path, ['fill']) })
  /** Writes the name of the icon on its frame, with the mark of its drawing if there is one. */
  const label = (glyph?: string) => {
    const frame = graph.getNode(id)
    if (!frame) throw new Error('The icon is gone')
    const icon = glyph ? { name: 'lucide:bell', glyph } : { name: 'lucide:bell' }
    graph.updateNode(id, { pluginData: withIcon(frame, icon) })
    return frame
  }
  label()
  return { graph, id, label, jsx: () => sceneNodeToJSX(id, graph) }
}

test('an icon is written as its name, its size and its color', () => {
  expect(place({ color: { r: 1, g: 0.8, b: 0, a: 1 } }).jsx()).toBe(
    '<Icon name="lucide:bell" size={20} color="#FFCC00" />'
  )
})

test.each([
  ['bell', ''],
  ['Icon / lucide:bell', ''],
  ['Alerts', ' label="Alerts"']
])('an icon called %p has its layer name only if someone chose it', (name, label) => {
  // Black goes without saying.
  expect(place({ name }).jsx()).toBe(`<Icon name="lucide:bell" size={20}${label} />`)
})

test('an icon that was drawn on is written as what is drawn', () => {
  const icon = place()
  icon.label(iconGlyph(icon.graph, icon.label()))
  expect(icon.jsx()).toStartWith('<Icon ')

  draw(icon.graph, ['RECTANGLE', { name: 'Dot', width: 4, height: 4 }], icon.id)
  const jsx = icon.jsx()
  expect(jsx).toStartWith('<Frame ')
  for (const name of ['outline', 'Dot']) expect(jsx).toContain(`name="${name}"`)
})
