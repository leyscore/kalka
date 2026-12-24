import { describe, expect, test } from 'bun:test'

import { Canvas } from '#core-tests/helpers/design-jsx'
import { bufferOf } from '#core-tests/helpers/fig/file'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import type { SceneNode } from '@kalka/scene-graph'

const variant = (name: string) => `
  <Component name="${name}">
    <Text propertyRefs={[{ propertyId: "words", field: "TEXT" }]}>Nothing yet</Text>
    <Text propertyRefs={[{ propertyId: "mark", field: "VISIBLE" }]}>Unread</Text>
  </Component>`
const MESSAGE = `
  <ComponentSet name="Message" properties={[
    { id: "words", name: "Words", type: "TEXT", defaultValue: "Nothing yet" },
    { id: "mark", name: "Mark", type: "BOOLEAN", defaultValue: "true" }
  ]}>${variant('from=them')}${variant('from=me')}</ComponentSet>`

/** A document that was saved with the component and opened again, which gives it other ids. */
async function reopened(): Promise<Canvas> {
  const canvas = new Canvas()
  await canvas.render(MESSAGE)
  await initCodec()
  const file = await exportFigFile(canvas.graph)
  return new Canvas(await parseFigFile(bufferOf(file), { populate: 'first-page' }))
}

/** The words of an instance that show. */
const shown = (canvas: Canvas, instance: SceneNode) =>
  canvas.inside(instance).flatMap(({ visible, text }) => (visible ? text : []))

describe('an instance of a saved component', () => {
  test('takes its variant and its properties by their names', async () => {
    const canvas = await reopened()
    const { layer, warnings } = await canvas.render(
      '<Instance of="Message" from="me" Words="On my way" Mark={false} />'
    )
    expect(warnings).toBeUndefined()
    expect(layer.name).toBe('from=me')
    expect(shown(canvas, layer)).toEqual(['On my way'])
  })

  test('takes a list of properties by their ids or names, but only those it has', async () => {
    const canvas = await reopened()
    const definitions = canvas.named('Message').componentPropertyDefinitions
    const id = definitions.find(({ name }) => name === 'Words')?.id ?? ''
    // The id the JSX gave to the property is not the one it has in the file.
    expect(id).not.toBeOneOf(['', 'words'])

    const set = (key: string) =>
      canvas.render(`<Instance of="Message" properties={{ "${key}": "On my way" }} />`)
    for (const key of [id, 'Words'])
      expect(shown(canvas, (await set(key)).layer)).toEqual(['On my way', 'Unread'])
    await expect(set('words')).rejects.toThrow('Unknown component property: words')
  })
})

describe('a word that is the id of a property and the name of another', () => {
  async function note() {
    const canvas = new Canvas()
    await canvas.render(`
      <Component name="Note" properties={[
        { id: "body", name: "Title", type: "TEXT", defaultValue: "Body" },
        { id: "Title", name: "Heading", type: "TEXT", defaultValue: "Heading" }
      ]}>
        <Text propertyRefs={[{ propertyId: "body", field: "TEXT" }]}>Body</Text>
      </Component>`)
    return canvas
  }

  test('is the id in a list of properties', async () => {
    const canvas = await note()
    const { layer } = await canvas.render('<Instance of="Note" properties={{ Title: "New" }} />')
    expect(layer.componentPropertyAssignments).toEqual({ Title: 'New' })
    expect(shown(canvas, layer)).toEqual(['Body'])
  })

  test('is the name as an attribute', async () => {
    const canvas = await note()
    const { layer } = await canvas.render('<Instance of="Note" Title="New" />')
    expect(layer.componentPropertyAssignments).toEqual({ body: 'New' })
    expect(shown(canvas, layer)).toEqual(['New'])
  })
})

test('a name that two properties have does not say which', async () => {
  const canvas = new Canvas()
  await canvas.render(`
    <Component name="Note" properties={[
      { id: "a", name: "Title", type: "TEXT", defaultValue: "A" },
      { id: "b", name: "Title", type: "TEXT", defaultValue: "B" }
    ]} />`)
  await expect(canvas.render('<Instance of="Note" Title="New" />')).rejects.toThrow(
    'Component property name Title is ambiguous; use one of the IDs: a, b'
  )
})

test('an instance is read in the direction of its component, unless it has its own', async () => {
  const canvas = new Canvas()
  await canvas.render('<Component name="Row" flex="row" dir="rtl" />')
  const as = async (own: string) =>
    (await canvas.render(`<Instance of="Row"${own} />`)).layer.layoutDirection

  expect(await as('')).toBe('RTL')
  expect(await as(' dir="ltr"')).toBe('LTR')
})
