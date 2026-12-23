import { describe, expect, test } from 'bun:test'

import {
  exportHTMLBundle,
  sceneNodesToTailwindJSX,
  sceneNodesToTailwindJSXWithLayers,
  sceneNodeToDesignDocument,
  writtenLayerDocument
} from '@kalka/dom-css/export'
import { SceneGraph } from '@kalka/scene-graph'

/** An artboard that keeps this code. */
function artboard(html: string) {
  const graph = new SceneGraph()
  const { id } = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Page',
    width: 800,
    height: 600,
    written: { html }
  })
  return { graph, id }
}

function code(html: string): string {
  const { graph, id } = artboard(html)
  return sceneNodesToTailwindJSX(graph, [id])
}

/** The classes of the element with this id. */
function classesOf(html: string, id = 'x'): string[] {
  const opening = code(html)
    .split('<')
    .find((tag) => tag.includes(`id="${id}"`))
  return /className="([^"]*)"/.exec(opening ?? '')?.[1].split(' ') ?? []
}

const styled = (css: string, body = '<div id="x">A</div>') => `<style>${css}</style>${body}`

describe('the rules of a written page', () => {
  test('become utilities on the elements they match, the winning ones only', () => {
    const classes = classesOf(
      styled('div { color: red; padding: 8px } #x { color: blue }', '<div id="x">A</div><p>B</p>')
    )
    expect(classes).toContain('p-2')
    expect(classes).toContain('text-[blue]')
    expect(classes).not.toContain('text-[red]')
  })

  test('become variants for a state, a screen and what is drawn around the content', () => {
    const classes = classesOf(
      styled(`#x:hover { color: red }
        @media (max-width: 500px) { #x { padding: 2px } }
        #x::before { content: 'a_b' }`)
    )
    expect(classes).toContain('hover:text-[red]')
    expect(classes.some((name) => /^max-\[[\d.]+px\]:p-\[2px\]$/.test(name))).toBe(true)
    expect(classes).toContain(String.raw`before:content-['a\_b']`)
  })

  test('reach an element from the state of the one around it', () => {
    const jsx = code(styled('a:hover b { color: red }', '<a href="#"><b id="x">B</b></a>'))
    const group = /group\/([\w-]+)/.exec(jsx)?.[1]
    expect(group).toBeDefined()
    expect(jsx).toContain(`group-hover/${group}:text-[red]`)
  })

  test('stay CSS where no utility says them', () => {
    const css = '@keyframes in { from { opacity: 0 } } #x { animation: in 1s }'
    expect(code(styled(css))).toStartWith('<style>{`\n@keyframes in')
    expect(code(styled('#x { color: red }'))).not.toContain('<style>')
  })
})

describe('the elements of a written page', () => {
  test('are named and start as React wants them', () => {
    const jsx = code(`<form><label for="a">A</label>
      <input id="a" value="1" tabindex="2" readonly>
      <input type="checkbox" checked>
      <select><option value="p">P</option><option value="q" selected>Q</option></select>
      <textarea>Hello</textarea><div popover style="color: red; --gap: 2px">Pop</div></form>`)
    for (const written of [
      'htmlFor="a"',
      'defaultValue="1" tabIndex="2" readOnly',
      'type="checkbox" defaultChecked',
      '<select defaultValue="q"',
      'defaultValue="Hello"',
      'popover=""'
    ])
      expect(jsx).toContain(written)
    expect(jsx).not.toContain(' selected')
  })

  test('show the images of the document', () => {
    const { graph, id } = artboard('<img src="kalka-image:pic" alt="">')
    graph.images.set('pic', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]))
    expect(sceneNodesToTailwindJSX(graph, [id])).toContain('src="data:image/')
  })

  test('name the layer each was written for', () => {
    const { graph, id } = artboard('<main><p>Text</p></main>')
    const { code: jsx, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, [id])
    expect(layerIds[0]).toBe(id)
    expect(layerIds).toHaveLength([...jsx.matchAll(/<[a-z]/g)].length)
  })
})

test('a layer that no code says has no code to give', () => {
  const { graph, id } = artboard('<p>Text</p>')
  const added = graph.createNode('RECTANGLE', id, { name: 'Box', width: 10, height: 10 })
  const drawn = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Drawn' })
  expect(writtenLayerDocument(graph, id)).not.toBeNull()
  expect(writtenLayerDocument(graph, added.id)).toBeNull()
  expect(writtenLayerDocument(graph, drawn.id)).toBeNull()
})

test('a page with utilities brings the base styles of Tailwind, and a fragment does not', async () => {
  const { graph, id } = artboard(styled('#x { padding: 8px }'))
  const utilities = writtenLayerDocument(graph, id) ?? undefined
  const drawn = sceneNodeToDesignDocument(graph, id)
  const written = async (html: 'standalone' | 'fragment') => {
    const { files } = await exportHTMLBundle(drawn, { html, utilities, fonts: 'none' })
    return String(files.find(({ path }) => path === 'index.html')?.content)
  }
  const page = await written('standalone')
  expect(page).toContain('@layer base')
  expect(page).toContain('.p-2')
  expect(await written('fragment')).toStartWith('<div class=')
})
