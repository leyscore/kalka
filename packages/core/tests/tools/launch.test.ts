import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { imageDescription, pageDetails, SceneGraph, siteDetails } from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const [home, prices] = ['Home', 'Prices'].map((name) => {
    const screen = figma.createFrame()
    screen.name = name
    screen.resize(1200, 800)
    return screen
  })
  const photo = figma.createRectangle()
  home.appendChild(photo)
  graph.updateNode(photo.id, {
    name: 'Photo',
    fills: [
      {
        type: 'IMAGE',
        imageHash: 'cafe',
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true
      }
    ]
  })
  const run = (name: string, args: Record<string, unknown> = {}) =>
    ALL_TOOLS.find((tool) => tool.name === name)?.execute(figma, args)
  return { graph, home, prices, photo, run }
}

describe('launch details', () => {
  test('tell what is left to say of the pages and the images', async () => {
    const { home, prices, photo, run } = setup()
    expect(await run('get_launch_details')).toEqual({
      site: {},
      pages: [
        {
          id: home.id,
          name: 'Home',
          route: '/',
          title: 'Home',
          description: '',
          gaps: ['description-missing']
        },
        {
          id: prices.id,
          name: 'Prices',
          route: '/prices',
          title: 'Prices',
          description: '',
          gaps: ['description-missing']
        }
      ],
      images_without_description: [{ id: photo.id, name: 'Photo' }]
    })
  })

  test('are filled in one call', async () => {
    const { graph, home, photo, run } = setup()
    run('set_launch_details', {
      site: { name: 'Acme', address: 'acme.test', language: 'en' },
      pages: [{ id: home.id, title: 'Acme, tools for all', description: 'All the tools.' }],
      images: [{ id: photo.id, description: 'A hammer on a bench' }]
    })
    expect(siteDetails(graph)).toEqual({ name: 'Acme', address: 'acme.test', language: 'en' })
    expect(await run('get_launch_details')).toMatchObject({
      pages: [
        { title: 'Acme, tools for all', description: 'All the tools.', gaps: [] },
        { title: 'Prices | Acme', gaps: ['description-missing'] }
      ],
      images_without_description: []
    })
    run('set_launch_details', {
      pages: [{ id: home.id, title: '' }],
      images: [{ id: photo.id, description: '' }]
    })
    expect(pageDetails(getNodeOrThrow(graph, home.id))).toEqual({ description: 'All the tools.' })
    expect(imageDescription(getNodeOrThrow(graph, photo.id))).toBe('')
  })

  test('change nothing when a part of the call is wrong', () => {
    const { graph, home, run } = setup()
    const site = { name: 'Acme' }
    const tries = [
      [{ site: { ...site, address: 'nowhere' } }, 'not the address'],
      [{ site, pages: [{ id: '9:9', title: 'Lost' }] }, 'not found'],
      [{ site, pages: [{ id: home.id, share_image: '9:9' }] }, 'not found'],
      [{ site, images: [{ id: '9:9', description: 'Lost' }] }, 'not found']
    ] as const
    for (const [args, reason] of tries)
      expect(run('set_launch_details', args)).toMatchObject({
        error: expect.stringContaining(reason)
      })
    expect(siteDetails(graph)).toEqual({})
  })
})
