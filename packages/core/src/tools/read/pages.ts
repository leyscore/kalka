import * as v from 'valibot'

import { computeBounds } from '@kalka/scene-graph/geometry'

import { text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { documentPages } from './target'

const noInput = v.strictObject({})

export const listPages = defineTool({
  name: 'list_pages',
  description: 'List all pages in the document.',
  execution: RUN.read,
  input: noInput,
  execute: (figma) => ({ current: figma.currentPage.name, pages: documentPages(figma) })
})

export const switchPage = defineTool({
  name: 'switch_page',
  description: 'Switch to a different page by name or ID.',
  execution: RUN.view,
  input: v.strictObject({ page: text('Page name or ID') }),
  execute(figma, { page: wanted }) {
    const named = figma.root.children.find(({ name }) => name === wanted)
    const page = named ?? figma.getNodeById(wanted)
    if (!page) return notFound(wanted, 'Page')
    figma.currentPage = page
    return { page: page.name, id: page.id }
  }
})

export const getCurrentPage = defineTool({
  name: 'get_current_page',
  description: 'Get the current page name and ID.',
  execution: RUN.read,
  input: noInput,
  execute: ({ currentPage: { id, name } }) => ({ id, name })
})

export const pageBounds = defineTool({
  name: 'page_bounds',
  description: 'Get bounding box of all objects on the current page.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: noInput,
  execute: ({ currentPage }) =>
    computeBounds(currentPage.children.map((layer) => layer.absoluteBoundingBox))
})
