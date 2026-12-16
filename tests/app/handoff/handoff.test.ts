import { describe, expect, test } from 'bun:test'

import { createPrototypeReaction, SceneGraph } from '@kalka/scene-graph'

import { diffPreview, handoffBranchName, pullRequestURL } from '@/app/handoff/git'
import { handoffMarkdown, type HandoffLabels } from '@/app/handoff/markdown'
import { fileSlug, handoffSummary } from '@/app/handoff/summary'

function design() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0]?.id
  if (!pageId) throw new Error('fixture')
  const library = graph.createNode('FRAME', pageId, {
    name: 'Library',
    x: 0,
    y: 5000,
    visible: false
  })
  const set = graph.createNode('COMPONENT_SET', library.id, { name: 'Button' })
  const idle = graph.createNode('COMPONENT', set.id, { name: 'State=Idle' })
  const hover = graph.createNode('COMPONENT', set.id, { name: 'State=Hover' })
  const home = graph.createNode('FRAME', pageId, { name: 'Home page', x: 0 })
  const cart = graph.createNode('FRAME', pageId, { name: 'Cart', x: 600 })
  const first = graph.createInstance(idle.id, home.id, { name: 'Buy' })
  const second = graph.createInstance(idle.id, cart.id, { name: 'Pay' })
  if (!first || !second) throw new Error('fixture')
  graph.updateNode(first.id, { reactions: [createPrototypeReaction(cart.id)] })
  return { graph, pageId, home, cart, hover, first }
}

const labels: HandoffLabels = {
  title: ({ name }) => `Handoff: ${name}`,
  intro: 'intro',
  screens: 'Screens',
  components: 'Components',
  states: 'States',
  allStates: 'All states',
  uses: (count) => `${count}`,
  interactions: 'Interactions',
  goesBack: 'back',
  opens: ({ url }) => `opens ${url}`,
  goesTo: ({ screen }) => `goes to ${screen}`,
  decisions: 'Decisions',
  files: 'Files',
  filesIntro: 'files',
  none: 'none',
  commit: ({ name }) => name
}

describe('preparing a page for developers', () => {
  test('the summary lists screens, components with their states, and interactions', () => {
    const { graph, pageId, home, cart } = design()
    const summary = handoffSummary(graph, pageId)
    expect(summary.screens.map((screen) => [screen.id, screen.file])).toEqual([
      [home.id, 'screens/home-page.html'],
      [cart.id, 'screens/cart.html']
    ])
    expect(summary.components).toHaveLength(1)
    expect(summary.components[0]).toMatchObject({
      name: 'Button',
      uses: 2,
      states: ['State=Idle'],
      allStates: ['State=Idle', 'State=Hover']
    })
    expect(summary.interactions).toEqual([
      {
        screen: 'Home page',
        layer: 'Buy',
        target: { kind: 'screen', id: cart.id },
        targetName: 'Cart'
      }
    ])
  })

  test('the page links each screen and adds project decisions only when there are some', () => {
    const { graph, pageId } = design()
    const summary = handoffSummary(graph, pageId)
    const without = handoffMarkdown('Shop', summary, labels, null)
    expect(without).toContain('screens/home-page.html')
    expect(without).not.toContain('## Decisions')
    expect(handoffMarkdown('Shop', summary, labels, '- Use 8px grid')).toContain('- Use 8px grid')
  })

  test('two screens with one name get two files', () => {
    const taken = new Set<string>()
    expect(fileSlug('Écran à propos', taken)).toBe('ecran-a-propos')
    expect(fileSlug('Écran à propos', taken)).toBe('ecran-a-propos-2')
    expect(fileSlug('***', taken)).toBe('screen')
  })

  test('a new branch never takes an existing name', () => {
    const day = new Date('2026-12-16T10:00:00Z')
    expect(handoffBranchName(day, [])).toBe('handoff-2026-12-16')
    expect(handoffBranchName(day, ['handoff-2026-12-16', 'handoff-2026-12-16-2'])).toBe(
      'handoff-2026-12-16-3'
    )
  })

  test('the pull request opens on the host of the repository', () => {
    const github = pullRequestURL('git@github.com:acme/app.git', 'handoff-1')
    expect(github).toBe('https://github.com/acme/app/compare/handoff-1?expand=1')
    expect(pullRequestURL('https://gitlab.com/acme/app', 'h')).toContain('merge_requests/new')
    expect(pullRequestURL('https://bitbucket.org/acme/app.git', 'h')).toContain('pull-requests/new')
    expect(pullRequestURL('https://git.example.com/acme/app', 'h')).toBeNull()
    expect(pullRequestURL('not a remote', 'h')).toBeNull()
  })

  test('the preview counts files and lines that change', () => {
    const before = new Map<string, string | Uint8Array>([
      ['README.md', 'a\nb\n'],
      ['logo.png', new Uint8Array([1, 2])]
    ])
    const files = [
      { path: 'README.md', content: 'a\nc\nd\n' },
      { path: 'logo.png', content: new Uint8Array([1, 2]) },
      { path: 'screens/home.html', content: 'x\n' }
    ]
    expect(diffPreview(files, before)).toEqual({ files: 2, added: 3, removed: 1 })
    expect(diffPreview(files.slice(1, 2), before)).toEqual({ files: 0, added: 0, removed: 0 })
  })
})
