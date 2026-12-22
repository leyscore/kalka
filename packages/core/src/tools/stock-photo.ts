import * as v from 'valibot'

import { text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { applyPhoto } from './stock-photo/apply'
import { getActiveProvider } from './stock-photo/providers'
import { parsePhotoRequests } from './stock-photo/requests'

export * from './stock-photo/providers'

const NO_PROVIDER = {
  error:
    'No stock photo provider configured. Ask the user to add an API key in AI chat settings. Available providers: Pexels, Unsplash.'
}

export const stockPhoto = defineTool({
  name: 'stock_photo',
  description:
    'Search stock photos and apply to leaf image placeholders or closed area geometry. ' +
    'Pass a JSON array; each item is {id, query, index?, orientation?}. ' +
    'Containers with content, text, lines, and structural nodes are rejected.',
  execution: RUN.editAsync,
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    requests: text(
      'JSON array: [{"id":"0:5","query":"mountain sunset"},{"id":"0:8","query":"business team","orientation":"square"}]'
    )
  }),
  async execute(figma, { requests: json }) {
    const provider = getActiveProvider()
    if (!provider) return NO_PROVIDER
    const requests = parsePhotoRequests(json)
    if ('error' in requests) return requests
    const results = await Promise.all(
      requests.map((request) => applyPhoto(figma, provider, request))
    )
    const failed = results.filter(({ error }) => error !== undefined).length
    return { applied: results.length - failed, failed, provider: provider.name, results }
  }
})
