import * as v from 'valibot'

import {
  imageDescriptionChange,
  linkableScreenOf,
  MAX_DETAIL,
  pageDetailsChange,
  siteDetailsChange,
  siteOrigin,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { createLinter } from '#core/lint'
import { nodeIdInput, text } from '#core/tools/input'
import { notFound, type ToolFailure } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** What people read of a site before they open it, for agents to read and to write. */

const detail = (about: string) => v.optional(v.pipe(text(about), v.maxLength(MAX_DETAIL)))

/** The images that nobody has said anything of, on the screens given. */
function undescribed(graph: SceneGraph, screens: string[]) {
  const linter = createLinter({ preset: 'accessibility', rules: ['image-description'] })
  return linter
    .lintGraph(graph, screens)
    .messages.map(({ nodeId, nodeName }) => ({ id: nodeId, name: nodeName }))
}

export const getLaunchDetails = defineTool({
  name: 'get_launch_details',
  description:
    'Read how the site this document draws will show once it is online: the name, address, ' +
    'language and tab icon of the site; for each page its route and the title and description ' +
    'that Google and shared links show, with what is left to do (`gaps`); and the images that ' +
    'have no description yet for people who cannot see them.',
  execution: RUN.readAsync,
  requiresCanvasKit: false,
  input: v.strictObject({}),
  execute: async ({ graph }) => {
    const { launchReadiness } = await import('#core/io/formats/site')
    const { site, pages } = launchReadiness(graph)
    return {
      site,
      pages: pages.map(({ id, name, route, title, description, details, gaps }) => ({
        id,
        name,
        route,
        title,
        description,
        ...(details.shareImage ? { share_image: details.shareImage } : {}),
        gaps
      })),
      images_without_description: undescribed(
        graph,
        pages.map(({ id }) => id)
      )
    }
  }
})

export const setLaunchDetails = defineTool({
  name: 'set_launch_details',
  description:
    'Write what people read of a site before they open it: its name, address, language and tab ' +
    'icon, the title and description of its pages, and what its images show. The site exports ' +
    'put them in the code. Call get_launch_details first, then fill every gap in one call, in ' +
    'the language of the page. Only what you pass changes; an empty text takes a detail away. ' +
    'Never make up an address: leave it out unless the person gave it.',
  execution: RUN.properties,
  requiresCanvasKit: false,
  input: v.strictObject({
    site: v.optional(
      v.strictObject({
        name: detail('What the site is called'),
        address: detail('Where it will be online, such as "https://example.com"'),
        language: detail('The language of its pages as a code, such as "en" or "fr"'),
        icon: detail('The layer to draw as the icon of the browser tab, by ID; best a square logo')
      })
    ),
    pages: v.optional(
      v.array(
        v.strictObject({
          id: nodeIdInput,
          title: detail('What the page is about and whose it is, in at most 60 characters'),
          description: detail(
            'One or two sentences that say what a visitor finds there, in 70 to 160 characters'
          ),
          share_image: detail(
            'A layer to show with links to the page, by ID, best 1200 × 630; the top of the page unless set'
          )
        })
      )
    ),
    images: v.optional(
      v.array(
        v.strictObject({
          id: nodeIdInput,
          description: v.pipe(
            text(
              'What the image shows, in one short sentence without "image of"; empty when it only decorates'
            ),
            v.maxLength(MAX_DETAIL)
          )
        })
      )
    )
  }),
  execute: ({ graph }, { site, pages = [], images = [] }) => {
    // All is checked first, so that a call that fails changes nothing.
    const changes: [id: string, change: () => Partial<SceneNode>][] = []
    const drawn = [site?.icon, ...pages.map(({ share_image }) => share_image)]
    for (const id of drawn) if (id && !graph.getNode(id)) return notFound(id)
    if (site) {
      if (site.address && !siteOrigin(site.address)) return notAnAddress(site.address)
      changes.push([graph.rootId, () => siteDetailsChange(graph, site)])
    }
    for (const { id, share_image, ...about } of pages) {
      const screen = linkableScreenOf(graph, id)
      if (!screen) return notFound(id, 'Screen')
      const image = share_image === undefined ? {} : { shareImage: share_image }
      changes.push([screen.id, () => pageDetailsChange(screen, { ...about, ...image })])
    }
    for (const { id, description } of images) {
      const layer = graph.getNode(id)
      if (!layer) return notFound(id)
      changes.push([id, () => imageDescriptionChange(layer, description)])
    }
    for (const [id, change] of changes) graph.updateNode(id, change())
    return { site: site !== undefined, pages: pages.length, images: images.length }
  }
})

const notAnAddress = (address: string): ToolFailure => ({
  error: `"${address}" is not the address of a site. Give one such as "https://example.com"`
})
