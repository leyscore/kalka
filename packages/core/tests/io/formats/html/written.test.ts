import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { renderNodesToHTML } from '@kalka/core/io'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph, setKeepsWrittenHTML } from '@kalka/scene-graph'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const BODY = `<main class="card">
  <!-- the way in -->
  <a href="/visit">Visit</a>
</main>`

const STYLE = '<style>\n  .card a:hover { color: red }\n</style>'

async function written(html: string) {
  const graph = new SceneGraph()
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  await write.execute(new FigmaAPI(graph), { html })
  return { graph, id: expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1)).id }
}

describe('exporting a page kept as it was written', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('gives its code, character for character, in a page of its own', async () => {
    const { graph, id } = await written(`${STYLE}\n${BODY}`)
    const { html } = await renderNodesToHTML(graph, [id], { html: 'standalone', pretty: true })
    expect(html).toStartWith('<!doctype html>')
    expect(html).toContain(`${STYLE}\n${BODY}`)
    expect(html).not.toContain('kalka-node')
  })

  test('adds to a whole page only what goes first in its head', async () => {
    const page = `<!doctype html>\n<!-- <head> -->\n<html lang="fr">\n<head>\n${STYLE}\n</head>\n<body>\n${BODY}\n</body>\n</html>\n`
    const { graph, id } = await written(page)
    const { html } = await renderNodesToHTML(graph, [id], { html: 'standalone' })
    const [before, after] = page.split(`<head>\n${STYLE}`)
    expect(html).toStartWith(`${before}<head>\n<style>:where(html)`)
    expect(html).toEndWith(`${STYLE}${after}`)
  })

  test('links its images as files beside it', async () => {
    const { graph, id } = await written(`<main><p>Hi</p><img src="${PIXEL}" alt="A dot"></main>`)
    const options = { html: 'standalone', assets: 'external' } as const
    const { html, assets } = await renderNodesToHTML(graph, [id], options, 'page.html')
    expect(assets).toHaveLength(1)
    expect(html).toContain(`<img src="${assets[0].path}" alt="A dot">`)
  })

  test('plays elsewhere from its code, its layers marked and nothing in it that runs', async () => {
    const page = `${STYLE}<main class="card" onclick="go()"><a href="javascript:go()">Visit</a><script>go()</script></main><p>Open</p>`
    const { graph, id } = await written(page)
    const [main] = graph.getChildren(id)
    const { html } = await renderNodesToHTML(graph, [id], { html: 'standalone', sourceIds: true })
    expect(html).toContain('.card a:hover { color: red }')
    expect(html).toContain(`<body data-kalka-node-id="${id}">`)
    expect(html).toContain(`<main data-kalka-node-id="${main.id}" class="card">`)
    expect(html).not.toContain('go()')
    expect(html).not.toContain('data-kalka-element')
  })
})
