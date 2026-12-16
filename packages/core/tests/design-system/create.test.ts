import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { createLinter } from '@kalka/core/lint'
import { htmlToSceneGraph } from '@kalka/dom-css'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { planDesignSystem } from '#core/design-system/extract'

const SITE = `<html><head><style>
  body { margin: 0; font-family: Inter; }
  .page { display: flex; flex-direction: column; gap: 32px; padding: 48px; width: 1200px; background: #ffffff; }
  .nav { display: flex; gap: 24px; padding: 16px 32px; background: #ffffff; }
  .btn { display: inline-flex; width: 132px; height: 40px; padding: 10px 18px; border-radius: 10px; background: #4f46e5; color: #ffffff; font-size: 15px; font-weight: 600; }
  .btn.ghost { background: #eef2ff; color: #4f46e5; }
  .grid { display: flex; gap: 24px; }
  .card { display: flex; flex-direction: column; gap: 12px; padding: 24px; border-radius: 14px; width: 320px; background: #f9fafb; box-shadow: 0 4px 12px #00000014; }
  h1 { font-size: 48px; font-weight: 700; color: #111827; margin: 0; }
  h3 { font-size: 20px; color: #111827; margin: 0; }
  p { font-size: 16px; color: #4b5563; margin: 0; }
</style></head><body><div class="page">
  <div class="nav"><a class="btn">Start free</a><a class="btn">Book a demo</a><a class="btn ghost">Docs</a></div>
  <h1>Ship faster</h1>
  <div class="grid">
    <div class="card"><h3>Fast</h3><p>Pages load in a blink.</p></div>
    <div class="card"><h3>Safe</h3><p>Every change is reviewed.</p></div>
    <div class="card"><h3>Open</h3><p>Your code stays yours.</p></div>
  </div>
</div></body></html>`

async function site(): Promise<{ graph: SceneGraph; pageId: string; rootId: string }> {
  const graph = await htmlToSceneGraph(SITE)
  const page = graph.getPages()[0]
  const root = graph.getChildren(page.id)[0]
  return { graph, pageId: page.id, rootId: root.id }
}

function all(graph: SceneGraph, rootId: string): SceneNode[] {
  const found: SceneNode[] = []
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    found.push(node)
    for (const child of node.childIds) visit(child)
  }
  visit(rootId)
  return found
}

describe('planDesignSystem', () => {
  test('finds the palette, type sizes, spacing, radii and shadows a site uses', async () => {
    const { graph, rootId } = await site()
    const plan = planDesignSystem(graph, [rootId], 'Acme')
    const hexes = plan.colors.map((color) => color.hex)
    expect(hexes).toContain('#4F46E5')
    expect(hexes).toContain('#F9FAFB')
    expect(plan.fontSizes.map((size) => size.value)).toEqual([15, 16, 20, 48])
    // The body size is the one that sets the most text.
    expect(plan.fontSizes.find((size) => size.value === 16)?.name).toBe('Font size/base')
    expect(plan.spacing.map((space) => space.value)).toEqual(expect.arrayContaining([12, 24, 32]))
    expect(plan.radii.map((radius) => radius.value)).toEqual([10, 14])
    expect(plan.shadows).toHaveLength(1)
    expect(plan.name).toBe('Acme')
  })

  test('names colors as palettes do', async () => {
    const { graph, rootId } = await site()
    const plan = planDesignSystem(graph, [rootId])
    const names = new Map(plan.colors.map((color) => [color.hex, color.name]))
    expect(names.get('#FFFFFF')).toBe('Color/White')
    expect(names.get('#4F46E5')).toBe('Color/Indigo/600')
    expect(names.get('#4B5563')).toBe('Color/Gray/600')
    expect(names.get('#EEF2FF')).toBe('Color/Indigo/50')
  })

  test('groups repeated buttons and cards as components, one per look', async () => {
    const { graph, rootId } = await site()
    const plan = planDesignSystem(graph, [rootId])
    const buttons = plan.components.filter((component) => component.kind === 'button')
    expect(buttons.map((button) => [button.name, button.occurrenceIds.length])).toEqual([
      ['Button/Primary', 2],
      ['Button/Secondary', 1]
    ])
    const cards = plan.components.filter((component) => component.kind === 'card')
    expect(cards.map((card) => [card.name, card.occurrenceIds.length])).toEqual([['Card', 3]])
  })
})

describe('createDesignSystem', () => {
  test('makes variables, binds the site to them and adds a System page', async () => {
    const { graph, rootId } = await site()
    const editor = createEditor({ graph })
    const result = editor.createDesignSystem([rootId], { name: 'Acme', pageName: 'System' })
    expect(result).not.toBeNull()
    if (!result) return
    const page = graph.getNode(result.pageId)
    expect(page?.name).toBe('System')
    const collection = graph.variableCollections.get(result.collectionId)
    expect(collection?.name).toBe('Acme')
    expect(collection?.variableIds.length).toBeGreaterThan(8)

    const texts = all(graph, rootId).filter((node) => node.type === 'TEXT')
    const heading = texts.find((node) => node.text === 'Ship faster')
    expect(heading?.boundVariables.fontSize).toBeDefined()
    const sizeVariable = graph.variables.get(heading?.boundVariables.fontSize ?? '')
    expect(sizeVariable?.scopes).toEqual(['FONT_SIZE'])
    expect(result.counts.bound).toBeGreaterThan(20)
  })

  test('turns the site copies into instances that keep their own labels', async () => {
    const { graph, rootId } = await site()
    const editor = createEditor({ graph })
    const result = editor.createDesignSystem([rootId])
    expect(result?.counts.components).toBe(3)
    expect(result?.counts.instances).toBe(6)
    const instances = all(graph, rootId).filter((node) => node.type === 'INSTANCE')
    const labels = instances.flatMap((instance) =>
      all(graph, instance.id)
        .filter((node) => node.type === 'TEXT')
        .map((node) => node.text)
    )
    expect(labels).toEqual(
      expect.arrayContaining(['Start free', 'Book a demo', 'Docs', 'Fast', 'Safe', 'Open'])
    )
    for (const id of result?.componentIds ?? []) {
      expect(graph.getNode(id)?.type).toBe('COMPONENT')
    }
  })

  test('leaves the site with nothing off the system', async () => {
    const { graph, pageId, rootId } = await site()
    createEditor({ graph }).createDesignSystem([rootId])
    const rules = [
      'consistent-spacing',
      'consistent-radius',
      'consistent-font-size',
      'no-hardcoded-colors',
      'effect-style-required',
      'no-detached-instances'
    ]
    const messages = createLinter({ preset: 'recommended', rules }).lintGraph(graph, [pageId])
    expect(messages.messages.map((message) => `${message.ruleId} ${message.nodeName}`)).toEqual([])
  })

  test('is one undo step', async () => {
    const { graph, rootId } = await site()
    const editor = createEditor({ graph })
    const pages = graph.getPages().length
    const variables = graph.variables.size
    const result = editor.createDesignSystem([rootId])
    expect(graph.getPages().length).toBe(pages + 1)
    editor.undoAction()
    expect(graph.getPages().length).toBe(pages)
    expect(graph.variables.size).toBe(variables)
    expect(all(graph, rootId).some((node) => node.type === 'INSTANCE')).toBe(false)
    editor.redoAction()
    expect(graph.getNode(result?.pageId ?? '')).toBeDefined()
  })

  test('does nothing on layers with nothing to read', () => {
    const editor = createEditor()
    const page = editor.graph.getPages()[0].id
    const empty = editor.graph.createNode('FRAME', page, { fills: [] })
    expect(editor.createDesignSystem([empty.id])).toBeNull()
  })
})
