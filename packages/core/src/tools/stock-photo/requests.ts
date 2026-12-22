import { safeDestr } from 'destr'

import { reporting, type ToolFailure } from '#core/tools/layers'

import type { PhotoRequest } from './apply'

/** Reads one request or a list of them; JSON that would touch a prototype is not JSON here. */
export function parsePhotoRequests(json: string): PhotoRequest[] | ToolFailure {
  const read = reporting(() => ({ value: safeDestr<PhotoRequest | PhotoRequest[]>(json) }))
  if ('error' in read) return { error: 'Invalid JSON in requests' }
  const requests = [read.value].flat()
  return requests.length > 0 ? requests : { error: 'Empty requests array' }
}
