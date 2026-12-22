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
    'Fill layers with photos from a stock library. It takes empty frames and closed shapes; text, ' +
    'lines and layers with something inside are refused. Several layers fit in one call, and ' +
    'index picks another photo of the same search.',
  capabilities: ['document:write', 'network:access'],
  execution: RUN.editAsync,
  input: v.strictObject({
    requests: text(
      'JSON array of {id, query, index?, orientation?}, orientation being landscape, portrait or square: ' +
        '[{"id":"1:4","query":"baker at work"},{"id":"1:9","query":"sourdough","index":2,"orientation":"square"}]'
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
