import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { canRender } from '#cli-tests/helpers/render-host'
import { openTerminal } from '#cli-tests/helpers/terminal'
import * as v from 'valibot'

setDefaultTimeout(60_000)

const kalka = openTerminal()

const COLUMN =
  '<div style="display:flex;flex-direction:column;gap:4px;padding:16px;width:300px"><p style="margin:0;line-height:20px">One</p><p style="margin:0;line-height:20px">Two</p></div>'
const PAGE = `<style>
  body { margin: 0; padding: 20px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .card { height: 50px; margin-top: 30px; }
  .title { margin: 0; font-size: 20px; line-height: 30px; }
</style>
<p class="title">Title</p>
<div class="grid"><div class="card"></div><div class="card"></div></div>
<canvas width="200" height="60"></canvas>`

const Boxes = v.record(
  v.string(),
  v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() })
)

/** Where a file has its layers, by name, as it was saved. */
async function saved(file: string) {
  const code = `return Object.fromEntries(figma.currentPage.findAll(() => true).map(
    ({ name, x, y, width, height }) => [name, { x, y, width, height }]))`
  const read = await kalka.with({ KALKA_LAYOUT: 'stored' }).json(['eval', file, '--code', code])
  return v.parse(Boxes, read)
}

async function call(tool: string, file: string, args: Record<string, unknown>) {
  const json = JSON.stringify(args)
  const { exitCode, stdout } = await kalka.run([
    'tool',
    'call',
    tool,
    file,
    '--args',
    json,
    '--write',
    '--json'
  ])
  expect(exitCode).toBe(0)
  return JSON.parse(stdout)
}

describe.skipIf(!canRender)('a page written without the app', () => {
  test('is as tall as what is in it', async () => {
    const file = await kalka.document('new.kalka')
    await call('write_html', file, { html: COLUMN })
    expect(await saved(file)).toMatchObject({
      div: { width: 332, height: 76 },
      One: { x: 16, y: 16, height: 20 },
      Two: { x: 16, y: 40, height: 20 }
    })
  })

  test('has its blocks, grids and margins where the browser puts them', async () => {
    const file = await kalka.document('new.kalka')
    await call('write_html', file, { html: PAGE })
    expect(await saved(file)).toMatchObject({
      Title: { x: 20, y: 20, height: 30 },
      grid: { x: 20, y: 50, height: 80 },
      card: { x: 485, y: 30, width: 475, height: 50 },
      canvas: { y: 130, width: 200, height: 60 }
    })
  })

  test('is laid out again when a tool changes its words', async () => {
    const file = await kalka.document('new.kalka')
    const { layers } = await call('write_html', file, { html: PAGE })
    await call('set_text', file, { id: layers[0].children[0].id, text: 'long words '.repeat(20) })
    const { Title, grid } = await saved(file)
    expect(Title.height).toBeGreaterThanOrEqual(60)
    expect(grid.y).toBe(20 + Title.height)
  })

  test('grows with its content inside a frame that keeps no code', async () => {
    const file = await kalka.document('new.kalka', (graph, page) => {
      graph.createNode('FRAME', page, { name: 'Around', width: 400, height: 300 })
    })
    const [around] = v.parse(
      v.array(v.string()),
      await kalka.json([
        'eval',
        file,
        '--code',
        'return figma.currentPage.children.map((n) => n.id)'
      ])
    )
    await call('write_html', file, { html: COLUMN, parent_id: around })
    expect(await saved(file)).toMatchObject({
      div: { width: 300, height: 76 },
      Two: { x: 16, y: 40 }
    })
  })

  test('is imported as it looks', async () => {
    const page = await kalka.write('page.html', PAGE)
    await kalka.json(['import', page, '--output', 'page.fig'])
    expect(await saved('page.fig')).toMatchObject({
      grid: { x: 20, y: 50, width: 1400, height: 80 },
      card: { x: 705, y: 30, width: 695, height: 50 }
    })
  })
})
