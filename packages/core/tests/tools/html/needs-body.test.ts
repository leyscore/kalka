import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

const writeHTML = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))

/** Whether the artboard of one element written with these `body` rules is the page around it. */
async function isPage(body: string, css: string) {
  const graph = new SceneGraph()
  await writeHTML.execute(new FigmaAPI(graph), {
    html: `<style>body{${body}}.only{${css}}</style><div class="only"><p>Text</p></div>`
  })
  const [artboard] = graph.getChildren(graph.getPages()[0].id)
  return artboard.writtenElement === null
}

describe('the artboard of a page with one element', () => {
  test.each([
    ['width:800px;height:600px', 'width:360px'],
    ['padding:40px', ''],
    ['margin:30px', ''],
    ['min-height:100vh;display:grid;place-items:center', 'width:360px'],
    ['background:#eee', 'max-width:600px;margin:0 auto']
  ])('is the page when its body is {%s} and the element {%s}', async (body, css) => {
    expect(await isPage(body, css)).toBe(true)
  })

  test.each([
    ['margin:0', 'width:390px'],
    ['margin:0;min-height:100vh;background:#eee', 'width:390px;background:#fff'],
    ['margin:0;font:16px Arial', 'max-width:600px'],
    ['padding:0;height:100%', 'width:390px;position:absolute;top:0;left:0']
  ])('is the element when its body is {%s} and the element {%s}', async (body, css) => {
    expect(await isPage(body, css)).toBe(false)
  })
})
