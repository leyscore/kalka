import * as v from 'valibot'

import { computeBounds } from '@kalka/scene-graph/geometry'

import { text } from '#core/tools/input'
import { notFound } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

import { documentPages } from './target'

const noInput = v.strictObject({})

export const listPages = defineTool({
  name: 'list_pages',
  description: 'List the pages of the document and say which one is open.',
  execution: RUN.read,
  input: noInput,
  execute: (figma) => ({ current: figma.currentPage.name, pages: documentPages(figma) })
})

export const switchPage = defineTool({
  name: 'switch_page',
  description: 'Open another page of the document.',
  execution: RUN.view,
  input: v.strictObject({ page: text('Name or ID of the page') }),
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
  description: 'Tell which page is open, by name and ID.',
  execution: RUN.read,
  input: noInput,
  execute: ({ currentPage: { id, name } }) => ({ id, name })
})

export const pageBounds = defineTool({
  name: 'page_bounds',
  description:
    'Measure the area that the layers of the current page take up, to find room next to them.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: noInput,
  execute: ({ currentPage }) =>
    computeBounds(currentPage.children.map((layer) => layer.absoluteBoundingBox))
})
