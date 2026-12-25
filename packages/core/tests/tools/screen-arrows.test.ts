import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS, CORE_TOOLS } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

function setup() {
  const figma = new FigmaAPI(new SceneGraph())
  const screen = (name: string) => {
    const frame = figma.createFrame()
    frame.name = name
    return frame
  }
  const [home, pricing, login] = ['Home', 'Pricing', 'Login'].map(screen)
  const run = (name: string, args: Record<string, unknown> = {}) =>
    ALL_TOOLS.find((tool) => tool.name === name)?.execute(figma, args)
  return { figma, home, pricing, login, run }
}

describe('link_screens', () => {
  test('is offered in every chat', () => {
    expect(CORE_TOOLS.map(({ name }) => name)).toContain('link_screens')
  })

  test('links all the pages of a site at once, and get_screen_links reads them', () => {
    const { home, pricing, login, run } = setup()
    const linked = run('link_screens', {
      links: [
        { from: home.id, to: pricing.id, label: 'See prices' },
        { from: home.id, to: login.id }
      ]
    })
    expect(linked).toMatchObject({
      links: [
        { from_name: 'Home', to_name: 'Pricing', label: 'See prices' },
        { from: home.id, to: login.id }
      ]
    })
    expect(run('get_screen_links')).toEqual(linked)
  })

  test('takes a layer for the screen it is in', () => {
    const { figma, home, pricing, run } = setup()
    const button = figma.createRectangle()
    home.appendChild(button)
    expect(run('link_screens', { links: [{ from: button.id, to: pricing.id }] })).toMatchObject({
      links: [{ from: home.id, to: pricing.id }]
    })
  })

  test('adds to the arrows there are, or replaces them', () => {
    const { home, pricing, login, run } = setup()
    run('link_screens', { links: [{ from: home.id, to: pricing.id }] })
    const second = [{ from: pricing.id, to: login.id }]
    expect(run('link_screens', { links: second })).toMatchObject({ links: [{}, {}] })
    expect(run('link_screens', { links: second, replace: true })).toMatchObject({ links: second })
    expect(run('link_screens', { links: [], replace: true })).toMatchObject({ links: [] })
  })

  test('changes nothing when a link cannot be made, and says why', () => {
    const { figma, home, pricing, run } = setup()
    const page = figma.createPage()
    const away = figma.createFrame()
    page.appendChild(away)
    const good = { from: home.id, to: pricing.id }
    const tries = [
      [{ from: home.id, to: '9:9' }, 'not found'],
      [{ from: home.id, to: away.id }, 'another page'],
      [{ from: home.id, to: home.id }, 'same screen']
    ]
    for (const [bad, reason] of tries)
      expect(run('link_screens', { links: [good, bad] })).toMatchObject({
        error: expect.stringContaining(String(reason))
      })
    expect(run('get_screen_links')).toMatchObject({ links: [] })
  })
})
