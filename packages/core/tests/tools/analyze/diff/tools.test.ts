import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'

import type { FigmaAPI } from '@kalka/core/figma-api'

import { callDiff, menuDocument, patchFrom } from './helpers'

/** A copy of a layer as scripts make one, with a child of it found by name. */
function copyOf(figma: FigmaAPI, id: string) {
  const copy = expectDefined(figma.getNodeById(id)).clone()
  const child = (name: string) => expectDefined(copy.children.find((layer) => layer.name === name))
  return { copy, child }
}

/** A patch that makes the menu half transparent and its logo 120 by 24. */
async function fadeAndGrow({ figma, menu }: ReturnType<typeof menuDocument>) {
  const { copy, child } = copyOf(figma, menu.id)
  copy.opacity = 0.5
  child('Logo').resize(120, 24)
  return patchFrom(figma, 'diff_create', { from: menu.id, to: copy.id })
}

describe('diff_create', () => {
  test('writes what takes one tree to another, which diff_apply then does', async () => {
    const { graph, figma, menu, logo, dot } = menuDocument()
    const { copy, child } = copyOf(figma, menu.id)
    copy.name = 'Menu, second try'
    copy.cornerRadius = 12
    child('Logo').resize(120, 24)
    copy.insertChild(0, child('Dot'))
    const help = figma.createText()
    help.name = 'Help'
    help.characters = 'Help'
    copy.appendChild(help)

    const ends = { from: menu.id, to: copy.id }
    const patch = await patchFrom(figma, 'diff_create', ends)
    expect(patch.split('\n').slice(0, 8)).toEqual([
      `@@ /Menu #${menu.id}`,
      '+rounded={12}',
      `@@ /Menu/Logo #${logo.id}`,
      '-w={80}',
      '-h={20}',
      '+w={120}',
      '+h={24}',
      `@@ /Menu/Help added to #${menu.id} at 2`
    ])
    expect(patch).toEndWith(`\n@@ /Menu/Dot #${dot.id} moved to 0`)

    expect(await callDiff(figma, 'diff_apply', { patch })).toMatchObject({ applied: 4, failed: 0 })
    // Only the added text is a new layer.
    expect(getNodeOrThrow(graph, menu.id).childIds.slice(0, 2)).toEqual([dot.id, logo.id])
    expect(getNodeOrThrow(graph, logo.id)).toMatchObject({ width: 120, height: 24 })
    expect(await callDiff(figma, 'diff_create', ends)).toEqual({
      diff: null,
      message: 'No differences found'
    })
  })

  test('names a root that does not exist', async () => {
    const { figma, menu } = menuDocument()
    expect(await callDiff(figma, 'diff_create', { from: menu.id, to: '9:9' })).toEqual({
      error: 'Node "9:9" not found'
    })
  })
})

describe('diff_apply', () => {
  test('leaves alone what no attribute covers', async () => {
    const { figma, menu } = menuDocument()
    const layer = expectDefined(figma.getNodeById(menu.id))
    layer.setPluginData('origin', 'import')
    await callDiff(figma, 'diff_apply', { patch: `@@ /Menu #${menu.id}\n+opacity={0.5}` })
    expect(layer.opacity).toBe(0.5)
    expect(layer.getPluginData('origin')).toBe('import')
  })

  test('removes a layer', async () => {
    const { graph, figma, logo } = menuDocument()
    const answer = await callDiff(figma, 'diff_apply', { patch: `@@ /x #${logo.id} removed` })
    expect(answer.results).toMatchObject([{ id: logo.id, status: 'removed' }])
    expect(graph.hasNode(logo.id)).toBe(false)
  })

  test('checks without applying on a dry run', async () => {
    const start = menuDocument()
    const patch = await fadeAndGrow(start)
    const answer = await callDiff(start.figma, 'diff_apply', { patch, dryRun: true })
    expect(answer.results?.map(({ changes }) => changes)).toEqual([['opacity'], ['w', 'h']])
    expect(getNodeOrThrow(start.graph, start.menu.id).opacity).toBe(1)
  })

  test('refuses old values that are no longer there, unless forced', async () => {
    const start = menuDocument()
    const { graph, figma, menu, logo } = start
    const patch = await fadeAndGrow(start)
    graph.updateNode(logo.id, { width: 90 })

    const refused = await callDiff(figma, 'diff_apply', { patch })
    expect(refused.error).toBe('Patch does not apply')
    expect(refused.results?.map(({ error }) => error)).toEqual([
      'Current state does not match: w: expected w={80}, found w={90}'
    ])
    // The menu's own values matched, and still nothing of the patch may land.
    expect(getNodeOrThrow(graph, menu.id).opacity).toBe(1)

    expect(await callDiff(figma, 'diff_apply', { patch, force: true })).toMatchObject({
      applied: 2
    })
    expect(getNodeOrThrow(graph, logo.id).width).toBe(120)
  })

  test('refuses to set an attribute the layer has gained since', async () => {
    const { graph, figma, logo } = menuDocument()
    const patch = await patchFrom(figma, 'diff_show', { id: logo.id, attributes: 'opacity={0.5}' })
    graph.updateNode(logo.id, { opacity: 0.8 })
    const { results } = await callDiff(figma, 'diff_apply', { patch })
    expect(results?.[0]?.error).toEndWith('opacity: expected none, found opacity={0.8}')
  })

  test.each([
    ['a value that cannot be read', '+w={wide}', 'wide is not defined'],
    ['an attribute nothing draws', '+sparkle={1}', 'Unsupported attribute "sparkle"']
  ])('refuses %s, even forced', async (_, line, error) => {
    const { graph, figma, menu, logo } = menuDocument()
    const patch = `@@ /Menu #${menu.id}\n+opacity={0.5}\n@@ /Menu/Logo #${logo.id}\n${line}`
    const answer = await callDiff(figma, 'diff_apply', { patch, force: true })
    expect(answer.results?.map((result) => result.error)).toEqual([error])
    expect(getNodeOrThrow(graph, menu.id).opacity).toBe(1)
  })

  test('takes back what it rendered when another addition cannot render', async () => {
    const { graph, figma, menu, logo, dot } = menuDocument()
    const patch = [
      `@@ /Menu #${menu.id}`,
      '+opacity={0.5}',
      `@@ /Menu/Bar added to #${menu.id} at 0`,
      '+<Rectangle name="Bar" />',
      // This JSX evaluates, so only rendering finds that there is no such component.
      `@@ /Menu/Key added to #${menu.id} at 1`,
      '+<Instance component="Nowhere" />'
    ].join('\n')
    const { results } = await callDiff(figma, 'diff_apply', { patch })
    expect(results?.[0]?.error).toContain('component not found: Nowhere')
    expect(getNodeOrThrow(graph, menu.id)).toMatchObject({
      opacity: 1,
      childIds: [logo.id, dot.id]
    })
  })

  test('says which line it cannot read, or that there is none', async () => {
    const { figma } = menuDocument()
    expect((await callDiff(figma, 'diff_apply', { patch: 'opacity' })).error).toBe(
      'Line 1: unexpected line: opacity'
    )
    expect((await callDiff(figma, 'diff_apply', { patch: '\n' })).error).toBe('No hunks found')
  })
})

describe('diff_show', () => {
  test('previews attributes as a patch, and changes nothing', async () => {
    const { graph, figma, menu } = menuDocument()
    const patch = await patchFrom(figma, 'diff_show', {
      id: menu.id,
      attributes: 'bg="#0000FF" h={100} w={240} opacity={0.5}'
    })
    expect(patch.split('\n')).toEqual([
      `@@ /Menu #${menu.id}`,
      '-bg="#FFFFFF"',
      '-w={200}',
      '+bg="#0000FF"',
      '+w={240}',
      '+opacity={0.5}'
    ])
    expect(getNodeOrThrow(graph, menu.id).width).toBe(200)

    await callDiff(figma, 'diff_apply', { patch })
    const after = getNodeOrThrow(graph, menu.id)
    expect(after).toMatchObject({ width: 240, opacity: 0.5 })
    expect(after.fills[0]?.color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  })

  test.each([
    ['h={100}', { diff: null, message: 'No changes' }],
    ['w={', { error: expect.stringContaining('Invalid JSX attributes') }],
    ['opacity={faint}', { error: expect.stringContaining('faint is not defined') }]
  ])('answers %j without a patch', async (attributes, answer) => {
    const { figma, menu } = menuDocument()
    expect(await callDiff(figma, 'diff_show', { id: menu.id, attributes })).toEqual(
      answer as Awaited<ReturnType<typeof callDiff>>
    )
  })
})
